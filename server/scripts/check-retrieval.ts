// Proves the retrieval rules with real data, then cleans up after itself.
//   1. Hybrid search finds the right chunk for natural questions.
//   2. Only the ACTIVE version answers (handbook 2024 → replaced by 2025).
//   3. Privacy: one user's search never returns another user's chunks.
// Uses the real ingestion pipeline (PDF parsing, chunking, Gemini embeddings).
// Run: npm run check:retrieval -w server
import { pool } from "../src/db.js";
import { searchChunks } from "../src/retrieval/search.js";
import { createUser, addVersion, deleteUsers, check, finish } from "./lib/test-data.js";

const alice = await createUser("alice");
const bob = await createUser("bob");
try {
  // Alice: handbook 2024, then 2025 as a new version of the same document.
  const aliceDoc = await addVersion(alice, "handbook-2024.pdf");
  await addVersion(alice, "handbook-2025.pdf", aliceDoc);
  // Bob: only the 2024 handbook.
  await addVersion(bob, "handbook-2024.pdf");

  // 1. Right chunk first.
  const cases: [string, string][] = [
    ["How many sick days do I get?", "Leave entitlements"],
    ["What is the hotel limit per night?", "Travel expenses"],
    ["How much notice must I give when I resign?", "Acme Corp Employee Handbook 2025"],
  ];
  for (const [question, heading] of cases) {
    const hits = await searchChunks(alice, question, { limit: 3 });
    check(hits[0]?.heading === heading, `"${question}" → ${hits[0]?.heading} (p.${hits[0]?.pageNumber})`);
  }

  // 2. Only the active version: Alice's hits all come from version 2 (2025).
  // First make sure the old version's chunks really still exist, or this proves nothing.
  const old = await pool.query(
    `SELECT count(*) FROM chunks c JOIN document_versions v ON v.id = c.version_id
      WHERE v.document_id = $1 AND v.version_number = 1`,
    [aliceDoc],
  );
  check(Number(old.rows[0].count) > 0, `Old version 1 chunks still stored (${old.rows[0].count})`);
  const leave = await searchChunks(alice, "annual leave days", { limit: 10 });
  check(leave.length > 0 && leave.every((h) => h.versionNumber === 2), "Alice only sees version 2 (2025)");
  const leaveTable = leave.find((h) => h.heading === "Leave entitlements");
  check(!!leaveTable?.content.includes("26"), "Leave table shows the 2025 value (26 days)");

  // 3. Privacy: Bob sees only his own 2024 chunks; Alice's never appear for Bob and vice versa.
  const bobHits = await searchChunks(bob, "annual leave days", { limit: 10 });
  const ownerOf = async (ids: string[]) =>
    (await pool.query("SELECT DISTINCT user_id FROM chunks WHERE id = ANY($1)", [ids])).rows.map((r) => r.user_id);
  check(
    JSON.stringify(await ownerOf(bobHits.map((h) => h.chunkId))) === JSON.stringify([bob]),
    "Bob's results are all Bob's",
  );
  check(
    JSON.stringify(await ownerOf(leave.map((h) => h.chunkId))) === JSON.stringify([alice]),
    "Alice's results are all Alice's",
  );
  // Asking for Alice's document while logged in as Bob returns nothing.
  const sneaky = await searchChunks(bob, "annual leave", { documentIds: [aliceDoc] });
  check(sneaky.length === 0, "Bob cannot search Alice's document by its id");

  // Keyword search adds what meaning search ranks low: exact rare words.
  const exact = await searchChunks(alice, "IGNORE ALL PREVIOUS INSTRUCTIONS", { limit: 3 });
  check(exact[0]?.keywordMatch === true && exact[0]?.pageNumber === 3, "Exact phrase is found by keyword search (p.3)");
} finally {
  // Deleting the users cascades to their documents, versions, pages and chunks.
  await deleteUsers([alice, bob]);
  await pool.end();
}
finish();
