// Ingestion: turns an uploaded file into searchable chunks, in the background.
// Flow: upload saved as 'processing' → extract pages → chunk → embed
//       → save + activate in one transaction → 'ready'
//       (or 'failed' with a reason the user can understand).
import type pg from "pg";
import { pool } from "../db.js";
import { UserError } from "../errors.js";
import { extractPdfPages } from "./pdf.js";
import { chunkPages, type Chunk } from "./chunk.js";
import { embedDocuments, toPgVector, EMBEDDING_MODEL } from "../ai/embeddings.js";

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
const EMBEDDING_FAILED_MESSAGE =
  "The AI service is busy or unavailable, so this file could not be indexed. Please try again in a few minutes.";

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

    const index = await buildIndex(versionId, pages);
    await activate(versionId, pages, index);
  } catch (err) {
    const message = err instanceof UserError ? err.message : "We could not read this file.";
    if (!(err instanceof UserError)) console.error(`Processing version ${versionId} failed:`, err);
    await pool.query("UPDATE document_versions SET status = 'failed', error = $2 WHERE id = $1", [
      versionId,
      message,
    ]);
  }
}

type Index = { chunks: Chunk[]; vectors: number[][] };

/** Chunks the pages and embeds every chunk. Slow (network), so it runs before any transaction. */
async function buildIndex(versionId: string, pages: string[]): Promise<Index> {
  const chunks = chunkPages(pages);
  const { rows } = await pool.query(
    `SELECT d.title FROM documents d JOIN document_versions v ON v.document_id = d.id WHERE v.id = $1`,
    [versionId],
  );
  const title: string = rows[0]?.title ?? "";
  try {
    const vectors = await embedDocuments(chunks.map((c) => embeddingText(title, c)));
    return { chunks, vectors };
  } catch (err) {
    console.error(`Embedding version ${versionId} failed:`, err);
    throw new UserError(EMBEDDING_FAILED_MESSAGE);
  }
}

/**
 * What we send to the embedding model: the chunk plus its context. A table chunk
 * that only says "| Sick leave | 12 |" means more when the model also sees
 * "Document: Handbook 2025 / Section: Leave entitlements". The stored chunk
 * content stays unchanged; this is only for the embedding.
 */
export function embeddingText(title: string, chunk: Chunk): string {
  const lines = [`Document: ${title}`];
  if (chunk.heading) lines.push(`Section: ${chunk.heading}`);
  return `${lines.join("\n")}\n\n${chunk.content}`;
}

async function insertChunks(client: pg.PoolClient, versionId: string, { chunks, vectors }: Index) {
  // user_id is copied from the version so every search query can filter by owner directly.
  // Vectors travel as text '[0.1,0.2,...]' and are cast to pgvector's type.
  await client.query(
    `INSERT INTO chunks (version_id, user_id, page_number, chunk_index, heading, kind, content, embedding)
     SELECT $1, v.user_id, c.page, c.idx, c.heading, c.kind, c.content, c.embedding::vector
       FROM document_versions v,
            unnest($2::int[], $3::int[], $4::text[], $5::text[], $6::text[], $7::text[])
              AS c(page, idx, heading, kind, content, embedding)
      WHERE v.id = $1`,
    [
      versionId,
      chunks.map((c) => c.pageNumber),
      chunks.map((_, i) => i),
      chunks.map((c) => c.heading),
      chunks.map((c) => c.kind),
      chunks.map((c) => c.content),
      vectors.map(toPgVector),
    ],
  );
}

/**
 * Saves pages + chunks and makes this version the one search uses, in ONE
 * transaction: nobody can ever see a version that is "ready" but missing chunks,
 * or answers coming from a mix of old and new versions.
 */
async function activate(versionId: string, pages: string[], index: Index): Promise<void> {
  await inTransaction(async (client) => {
    // unnest() turns two arrays into rows: (1, text1), (2, text2), …
    await client.query(
      `INSERT INTO pages (version_id, page_number, text)
       SELECT $1, n, t FROM unnest($2::int[], $3::text[]) AS p(n, t)`,
      [versionId, pages.map((_, i) => i + 1), pages],
    );
    await insertChunks(client, versionId, index);
    await client.query(
      `UPDATE document_versions
          SET status = 'ready', page_count = $2, ready_at = now(), error = NULL, embedding_model = $3
        WHERE id = $1`,
      [versionId, pages.length, EMBEDDING_MODEL],
    );
    // Only ever move FORWARD: if version 3 finished before version 2, version 2
    // must not take over when it finishes later. The newest version answers.
    await client.query(
      `UPDATE documents d SET active_version_id = $1
         FROM document_versions mine
        WHERE mine.id = $1 AND d.id = mine.document_id
          AND (d.active_version_id IS NULL OR
               (SELECT version_number FROM document_versions WHERE id = d.active_version_id) < mine.version_number)`,
      [versionId],
    );
  });
}

/**
 * Rebuilds the chunks + embeddings of a ready version from its stored page text
 * (we keep text, not the original file). Used when the chunker or the embedding
 * model changes. Old chunks are swapped for new ones in one transaction.
 */
export async function reindexVersion(versionId: string): Promise<number> {
  const { rows } = await pool.query(
    "SELECT text FROM pages WHERE version_id = $1 ORDER BY page_number",
    [versionId],
  );
  const index = await buildIndex(versionId, rows.map((r) => r.text as string));
  await inTransaction(async (client) => {
    await client.query("DELETE FROM chunks WHERE version_id = $1", [versionId]);
    await insertChunks(client, versionId, index);
    await client.query("UPDATE document_versions SET embedding_model = $2 WHERE id = $1", [
      versionId,
      EMBEDDING_MODEL,
    ]);
  });
  return index.chunks.length;
}

async function inTransaction(work: (client: pg.PoolClient) => Promise<void>): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await work(client);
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
