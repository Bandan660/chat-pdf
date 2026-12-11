// Chunking: cuts page text into small pieces (~1,200 characters) for search.
//
// Stage 1. BLOCKS:  split each page into paragraphs, headings and tables.
// Stage 2. PIECES:  break blocks that are too big (tables between rows with the
//                   header repeated; paragraphs between sentences).
// Stage 3. CHUNKS:  pack pieces together up to the target size, repeating the end
//                   of the previous chunk (overlap). Chunks never cross pages, and
//                   each one remembers the heading it sits under.

export const TARGET_CHARS = 1200; // aim for about this size (~200 words)
export const OVERLAP_CHARS = 200; // text repeated from the previous chunk
export const MAX_PIECE_CHARS = 1400; // largest single piece: piece + overlap stays under ~1,600

export type Chunk = {
  pageNumber: number;
  heading: string | null;
  kind: "text" | "table";
  content: string;
};

type Block = { type: "heading" | "paragraph" | "table"; lines: string[] };
type Piece = { type: Block["type"]; text: string };

const isTableRow = (line: string) => line.startsWith("| ") && line.endsWith(" |");

// Footers like "Page 3" or "3 of 10" are not real headings.
const isPageLabel = (line: string) => /^(page\s*)?\d+(\s*(of|\/)\s*\d+)?$/i.test(line.trim());

/** A short single line that doesn't end like a sentence, or a markdown "# Title". */
function isHeadingLine(line: string): boolean {
  const t = line.trim();
  if (/^#{1,6}\s+\S/.test(t)) return true;
  return t.length > 0 && t.length <= 80 && !/[.,;:!?]$/.test(t) && !isPageLabel(t) && !isTableRow(t);
}

const headingText = (line: string) => line.trim().replace(/^#{1,6}\s+/, "");

/** Stage 1: page text → blocks. Tables are runs of "| ... |" lines. */
function toBlocks(pageText: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let table: string[] = [];

  const endPara = () => {
    if (para.length === 0) return;
    // A paragraph that is one short line with no full stop is a heading.
    blocks.push({ type: para.length === 1 && isHeadingLine(para[0]) ? "heading" : "paragraph", lines: para });
    para = [];
  };
  const endTable = () => {
    if (table.length) blocks.push({ type: "table", lines: table });
    table = [];
  };

  for (const raw of pageText.split("\n")) {
    const line = raw.trimEnd();
    if (isPageLabel(line)) continue; // "Page 3" footers are noise for search
    if (isTableRow(line)) {
      endPara();
      table.push(line);
    } else if (line.trim() === "") {
      endPara();
      endTable();
    } else {
      endTable();
      // Markdown headings start a new block even without a blank line before them.
      if (/^#{1,6}\s+\S/.test(line.trim())) {
        endPara();
        para.push(line);
        endPara();
      } else {
        para.push(line);
      }
    }
  }
  endPara();
  endTable();
  return blocks;
}

/** Splits text into sentences (keeps the punctuation). */
function sentences(text: string): string[] {
  return text.match(/[^.!?]+(?:[.!?]+["')\]]*|$)\s*/g)?.map((s) => s.trim()).filter(Boolean) ?? [text];
}

/** Packs small strings together into strings of at most `max` characters. */
function pack(parts: string[], max: number, joiner: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (const part of parts) {
    if (cur && cur.length + joiner.length + part.length > max) {
      out.push(cur);
      cur = "";
    }
    cur = cur ? cur + joiner + part : part;
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Last resort for a sentence that is itself too long: cut between words, and cut
 * any "word" still too long by characters (Chinese/Japanese text has no spaces).
 */
function splitByWords(text: string, max: number): string[] {
  const words = text.split(/\s+/).flatMap((w) =>
    w.length > max ? (w.match(new RegExp(`[\\s\\S]{1,${max}}`, "g")) ?? []) : [w],
  );
  return pack(words, max, " ");
}

/** Stage 2: blocks → pieces that each fit in MAX_PIECE_CHARS. */
function toPieces(block: Block): Piece[] {
  const text = block.lines.join("\n");
  if (text.length <= MAX_PIECE_CHARS) return [{ type: block.type, text }];

  if (block.type === "table") {
    // Split BETWEEN rows, and start every part with the header row, so numbers
    // in later parts still know which column they belong to.
    const [header, ...rows] = block.lines;
    return pack(rows, MAX_PIECE_CHARS - header.length - 1, "\n").map((part) => ({
      type: "table" as const,
      text: `${header}\n${part}`,
    }));
  }

  // Long paragraph: split between sentences (between words if a sentence is huge).
  const parts = sentences(block.lines.join(" ")).flatMap((s) =>
    s.length > MAX_PIECE_CHARS ? splitByWords(s, MAX_PIECE_CHARS) : [s],
  );
  return pack(parts, MAX_PIECE_CHARS, " ").map((t) => ({ type: "paragraph" as const, text: t }));
}

/** The end of a text, cut at a sentence start, at most OVERLAP_CHARS long. */
function overlapTail(text: string): string {
  let tail = "";
  for (const s of sentences(text.replace(/\n/g, " ")).reverse()) {
    if (tail.length + s.length + 1 > OVERLAP_CHARS) break;
    tail = tail ? `${s} ${tail}` : s;
  }
  return tail;
}

/** Stage 3: all pages → chunks. */
export function chunkPages(pages: string[]): Chunk[] {
  const chunks: Chunk[] = [];
  let heading: string | null = null; // carries over to the next page: sections span pages

  pages.forEach((pageText, i) => {
    const pageNumber = i + 1;
    let parts: Piece[] = []; // pieces in the chunk being built
    let size = 0;
    let chunkHeading = heading;
    let overlap = ""; // repeated text at the start of this chunk

    const flush = () => {
      if (parts.length === 0) return;
      const body = parts.map((p) => p.text).join("\n\n");
      chunks.push({
        pageNumber,
        heading: chunkHeading,
        kind: parts.some((p) => p.type === "table") ? "table" : "text",
        content: overlap ? `${overlap}\n\n${body}` : body,
      });
      // Overlap only from prose: a table's header row is already repeated when it splits.
      const last = parts[parts.length - 1];
      overlap = last.type === "paragraph" ? overlapTail(last.text) : "";
      parts = [];
      size = overlap.length;
    };

    for (const block of toBlocks(pageText)) {
      for (const piece of toPieces(block)) {
        // A heading starts a new chunk when the current one is already half full,
        // so sections stay together instead of a heading dangling at the end.
        const full = size + piece.text.length + 2 > TARGET_CHARS;
        const newSection = piece.type === "heading" && size > TARGET_CHARS / 2;
        if (parts.length > 0 && (full || newSection)) flush();
        if (piece.type === "heading") {
          heading = headingText(piece.text);
          if (parts.length === 0) {
            overlap = ""; // a new section starts clean: no text dragged in from the last one
            size = 0;
          }
        }
        if (parts.length === 0) chunkHeading = heading;
        parts.push(piece);
        size += piece.text.length + 2;
      }
    }
    flush();
  });

  return chunks;
}
