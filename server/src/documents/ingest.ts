// Ingestion: turns an uploaded file into stored page text, in the background.
// Flow: upload saved as 'processing' → extract pages → save + activate → 'ready'
//       (or 'failed' with a reason the user can understand).
import { pool } from "../db.js";
import { UserError } from "../errors.js";
import { extractPdfPages } from "./pdf.js";
import { chunkPages, type Chunk } from "./chunk.js";

export type FileKind = "pdf" | "text";

/** Reads the text of each page. Returns one string per page. */
async function extractPages(kind: FileKind, buffer: Buffer): Promise<string[]> {
  if (kind === "text") {
    // A plain text file has no pages, so it is one "page".
    return [buffer.toString("utf8")];
  }
  return extractPdfPages(buffer);
}

const SCANNED_MESSAGE =
  "No readable text found. This PDF looks like scanned images; scanned PDFs are not supported yet (they need OCR).";

// Postgres text cannot contain the NUL character (\u0000), which some PDFs produce.
function clean(text: string): string {
  return text.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").trim();
}

/**
 * Processes one uploaded version. Runs in the background: the upload request has
 * already answered, so errors are saved on the version instead of being thrown.
 */
export async function processVersion(versionId: string, kind: FileKind, buffer: Buffer): Promise<void> {
  try {
    const pages = (await extractPages(kind, buffer)).map(clean);

    const totalChars = pages.reduce((sum, p) => sum + p.length, 0);
    if (totalChars === 0) {
      throw new UserError(kind === "pdf" ? SCANNED_MESSAGE : "This file is empty.");
    }
    // Fewer than ~20 characters per page on average: probably scanned pages with
    // only a page number or header as real text. Answers would be mostly missing.
    if (kind === "pdf" && totalChars / pages.length < 20) {
      throw new UserError(SCANNED_MESSAGE);
    }

    const chunks = chunkPages(pages);
    await activate(versionId, pages, chunks);
  } catch (err) {
    const message = err instanceof UserError ? err.message : "We could not read this file.";
    if (!(err instanceof UserError)) console.error(`Processing version ${versionId} failed:`, err);
    await pool.query("UPDATE document_versions SET status = 'failed', error = $2 WHERE id = $1", [
      versionId,
      message,
    ]);
  }
}

/**
 * Saves the pages and makes this version the one search uses, in ONE transaction:
 * nobody can ever see a version that is "ready" but missing pages, or answers
 * coming from a mix of old and new versions.
 */
async function activate(versionId: string, pages: string[], chunks: Chunk[]): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // unnest() turns two arrays into rows: (1, text1), (2, text2), …
    await client.query(
      `INSERT INTO pages (version_id, page_number, text)
       SELECT $1, n, t FROM unnest($2::int[], $3::text[]) AS p(n, t)`,
      [versionId, pages.map((_, i) => i + 1), pages],
    );
    // The chunks that search will use. user_id is copied from the version so
    // every search query can filter by owner directly.
    await client.query(
      `INSERT INTO chunks (version_id, user_id, page_number, chunk_index, heading, kind, content)
       SELECT $1, v.user_id, c.page, c.idx, c.heading, c.kind, c.content
         FROM document_versions v,
              unnest($2::int[], $3::int[], $4::text[], $5::text[], $6::text[])
                AS c(page, idx, heading, kind, content)
        WHERE v.id = $1`,
      [
        versionId,
        chunks.map((c) => c.pageNumber),
        chunks.map((_, i) => i),
        chunks.map((c) => c.heading),
        chunks.map((c) => c.kind),
        chunks.map((c) => c.content),
      ],
    );
    await client.query(
      `UPDATE document_versions
          SET status = 'ready', page_count = $2, ready_at = now(), error = NULL
        WHERE id = $1`,
      [versionId, pages.length],
    );
    await client.query(
      `UPDATE documents SET active_version_id = $1
        WHERE id = (SELECT document_id FROM document_versions WHERE id = $1)`,
      [versionId],
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** On server start: anything still 'processing' was interrupted and cannot resume. */
export async function recoverInterruptedProcessing(): Promise<void> {
  const { rowCount } = await pool.query(
    `UPDATE document_versions
        SET status = 'failed', error = 'Processing was interrupted. Please upload the file again.'
      WHERE status = 'processing'`,
  );
  if (rowCount) console.log(`Marked ${rowCount} interrupted upload(s) as failed.`);
}
