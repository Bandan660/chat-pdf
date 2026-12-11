// Helpers for check scripts: throwaway users and documents, ingested through the
// real pipeline (PDF parsing, chunking, embeddings). Callers delete the users at
// the end; that cascades to everything they own.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "../../src/db.js";
import { processVersion } from "../../src/documents/ingest.js";

const samples = path.resolve(import.meta.dirname, "../../../samples");

export async function createUser(label: string): Promise<string> {
  const { rows } = await pool.query(
    "INSERT INTO users (email, password_hash) VALUES ($1, 'not-a-real-hash') RETURNING id",
    [`check-${label}-${Date.now()}@example.com`],
  );
  return rows[0].id;
}

/** Adds a version to a document (creating the document if needed) and ingests it. */
export async function addVersion(userId: string, file: string, documentId?: string): Promise<string> {
  if (!documentId) {
    const d = await pool.query("INSERT INTO documents (user_id, title) VALUES ($1, 'Handbook') RETURNING id", [userId]);
    documentId = d.rows[0].id as string;
  }
  const buffer = await readFile(path.join(samples, file));
  const v = await pool.query(
    `INSERT INTO document_versions (document_id, user_id, version_number, filename, mime_type, size_bytes, sha256)
     VALUES ($1, $2, (SELECT coalesce(max(version_number), 0) + 1 FROM document_versions WHERE document_id = $1),
             $3, 'application/pdf', $4, 'test') RETURNING id`,
    [documentId, userId, file, buffer.length],
  );
  await processVersion(v.rows[0].id, "pdf", buffer);
  const s = await pool.query("SELECT status, error FROM document_versions WHERE id = $1", [v.rows[0].id]);
  if (s.rows[0].status !== "ready") throw new Error(`${file} failed: ${s.rows[0].error}`);
  return documentId;
}

export async function deleteUsers(ids: string[]): Promise<void> {
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [ids]);
  const left = await pool.query("SELECT count(*) FROM chunks WHERE user_id = ANY($1)", [ids]);
  console.log(`cleanup: ${left.rows[0].count} test chunks left`);
}

let failures = 0;
export function check(ok: boolean, label: string): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) failures++;
}
export function finish(): never {
  console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed.");
  process.exit(failures ? 1 : 0);
}
