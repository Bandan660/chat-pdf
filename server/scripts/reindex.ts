// Re-chunks and re-embeds ready versions whose embeddings are missing or were made
// by a different model than the current one. Safe to run any time.
// Run: npm run reindex -w server
import { pool } from "../src/db.js";
import { reindexVersion } from "../src/documents/ingest.js";
import { EMBEDDING_MODEL } from "../src/ai/embeddings.js";

const { rows } = await pool.query(
  `SELECT id FROM document_versions
    WHERE status = 'ready' AND embedding_model IS DISTINCT FROM $1`,
  [EMBEDDING_MODEL],
);
console.log(`${rows.length} version(s) to reindex with ${EMBEDDING_MODEL}.`);
for (const { id } of rows) {
  const count = await reindexVersion(id);
  console.log(`  ${id}: ${count} chunks`);
}
await pool.end();
