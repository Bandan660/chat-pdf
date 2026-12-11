// PDF → text, one string per page.
// A PDF has no "lines", "paragraphs" or "tables": only pieces of text drawn at x/y
// positions. We rebuild lines (same y), table columns (big x gaps) and paragraphs
// (big y gaps) ourselves, so tables keep their row/column meaning.
import path from "node:path";
import { createRequire } from "node:module";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { TextItem } from "pdfjs-dist/types/src/display/api.js";
import { UserError } from "../errors.js";

export const MAX_PDF_PAGES = 500;

// Font data that ships with pdf.js. Without the "cmaps", text in Chinese,
// Japanese or Korean PDFs often comes out as garbage.
// pdf.js requires these folder paths to end with "/" and reads them with fs.readFile,
// which accepts "/" on Windows too, so we always use forward slashes.
const pdfjsDir = path.dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
const toFolderUrl = (dir: string) => dir.split(path.sep).join("/") + "/";
const CMAP_URL = toFolderUrl(path.join(pdfjsDir, "cmaps"));
const FONT_URL = toFolderUrl(path.join(pdfjsDir, "standard_fonts"));

/** One piece of text with its position on the page. */
type Piece = { text: string; x: number; y: number; width: number; size: number };

export async function extractPdfPages(buffer: Buffer): Promise<string[]> {
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    cMapUrl: CMAP_URL,
    cMapPacked: true,
    standardFontDataUrl: FONT_URL,
    disableFontFace: true, // we only read text; no need to load fonts for drawing
    verbosity: 0, // don't fill the server log with font warnings
  });

  let doc;
  try {
    doc = await loadingTask.promise;
  } catch (err) {
    const name = (err as { name?: string }).name;
    if (name === "PasswordException") {
      throw new UserError("This PDF is password-protected. Please upload a version without a password.");
    }
    if (name === "InvalidPDFException" || name === "FormatError") {
      throw new UserError("This PDF looks damaged and could not be opened.");
    }
    throw err;
  }

  try {
    if (doc.numPages > MAX_PDF_PAGES) {
      throw new UserError(`This PDF has ${doc.numPages} pages. The limit is ${MAX_PDF_PAGES}.`);
    }

    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      pages.push(piecesToText(toPieces(content.items)));
      page.cleanup(); // free memory page by page: long PDFs would otherwise pile up
    }
    return pages;
  } finally {
    // Frees all memory for this PDF (in pdf.js v6 destroy() is on the loading task).
    await loadingTask.destroy();
  }
}

/** Keeps the real text items and reads their position and size. */
function toPieces(items: unknown[]): Piece[] {
  const pieces: Piece[] = [];
  for (const item of items as TextItem[]) {
    if (typeof item.str !== "string" || item.str.trim() === "") continue;
    // transform = [a, b, c, d, x, y]: x/y is where the text starts;
    // the length of (c, d) is the font size, even for rotated or stretched text.
    const [, , c, d, x, y] = item.transform as number[];
    const size = Math.hypot(c, d) || item.height || 10;
    pieces.push({ text: item.str, x, y, width: item.width, size });
  }
  return pieces;
}

/** Rebuilds lines, table rows and paragraphs from positioned pieces. */
function piecesToText(pieces: Piece[]): string {
  if (pieces.length === 0) return "";

  // 1) LINES: sort top to bottom (PDF y grows UPWARDS), then group pieces whose
  //    y is within half a font size of each other: they sit on the same line.
  const sorted = [...pieces].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Piece[][] = [];
  for (const p of sorted) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0].y - p.y) <= Math.max(line[0].size, p.size) * 0.5) {
      line.push(p);
    } else {
      lines.push([p]);
    }
  }

  // 2) COLUMNS: inside a line, go left to right. A gap wider than ~1.5 font sizes
  //    is not a normal space between words: it is a jump to the next table column.
  const out: string[] = [];
  let prevY: number | null = null;
  let prevSize = 10;
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    const cells: string[] = [line[0].text];
    for (let i = 1; i < line.length; i++) {
      const prev = line[i - 1];
      const cur = line[i];
      const gap = cur.x - (prev.x + prev.width);
      if (gap > cur.size * 1.5) {
        cells.push(cur.text); // new column
      } else {
        const glue = gap > cur.size * 0.1 && !cells[cells.length - 1].endsWith(" ") && !cur.text.startsWith(" ");
        cells[cells.length - 1] += (glue ? " " : "") + cur.text;
      }
    }
    const tidy = cells.map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);

    // Lines with 2+ columns are written as table rows: | Leave type | Days |
    const isRow = tidy.length >= 2;
    const text = isRow ? `| ${tidy.join(" | ")} |` : tidy.join(" ");

    // 3) PARAGRAPHS: a vertical jump bigger than ~1.8 line heights = new paragraph,
    //    except between two table rows: tall rows must not split a table apart.
    const y = line[0].y;
    const prevWasRow = out.length > 0 && out[out.length - 1].startsWith("| ");
    if (prevY !== null && prevY - y > prevSize * 1.8 && !(isRow && prevWasRow)) out.push("");
    prevY = y;
    prevSize = line[0].size;

    // Known limitation: a table cell that wraps onto several lines is not rebuilt
    // as one cell (its label can land between the wrapped lines). The text is kept,
    // just not in table form. Upgrade path: send table pages to a vision model.
    out.push(text);
  }
  return out.join("\n");
}
