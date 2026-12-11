// End-to-end check of versions, delete and privacy, through the real HTTP API.
// Needs the app running (npm run dev). Uses ~5 AI calls.
// Run: npm run check:lifecycle -w server     (API_URL defaults to http://localhost:4000/api)
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "../src/db.js";
import { check, finish } from "./lib/test-data.js";

const API = process.env.API_URL ?? "http://localhost:4000/api";
const samples = path.resolve(import.meta.dirname, "../../samples");
const emails: string[] = [];

async function signup(tag: string): Promise<string> {
  const email = `check-life-${tag}-${Date.now()}@example.com`;
  emails.push(email);
  const res = await fetch(`${API}/auth/signup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "correct-horse-1" }),
  });
  return res.headers.get("set-cookie")!.split(";")[0];
}

async function call(cookie: string, method: string, url: string, body?: unknown) {
  const res = await fetch(`${API}${url}`, {
    method,
    headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as any };
}

async function upload(cookie: string, url: string, file: string) {
  const form = new FormData();
  form.append("file", new Blob([await readFile(path.join(samples, file))], { type: "application/pdf" }), file);
  const res = await fetch(`${API}${url}`, { method: "POST", headers: { cookie }, body: form });
  return { status: res.status, data: (await res.json()) as any };
}

async function waitIdle(cookie: string, docId: string) {
  for (;;) {
    const { data } = await call(cookie, "GET", "/documents");
    const doc = data.documents.find((d: any) => d.id === docId);
    if (!doc.versions.some((v: any) => v.status === "processing")) return doc;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

async function ask(cookie: string, question: string) {
  const { data } = await call(cookie, "POST", "/chat", { question });
  return data.messages[1];
}

const alice = await signup("alice");
const bob = await signup("bob");
try {
  // Version 1: the 2024 handbook.
  const first = await upload(alice, "/documents", "handbook-2024.pdf");
  const docId: string = first.data.document.id;
  let doc = await waitIdle(alice, docId);
  check(doc.activeVersionNumber === 1, "v1 (2024) is active");
  let a = await ask(alice, "How many sick days do I get per year?");
  check(a.content.includes("10") && a.sources[0]?.versionNumber === 1, `v1 answer: ${a.content}`);

  // Version 2: the 2025 handbook. While it is processing, v1 still answers.
  const second = await upload(alice, `/documents/${docId}/versions`, "handbook-2025.pdf");
  check(second.status === 202 && second.data.document.versionNumber === 2, "v2 upload accepted");
  const during = (await call(alice, "GET", "/documents")).data.documents[0];
  check(during.activeVersionNumber === 1, "while v2 is processing, v1 stays active");
  // A different file (not a duplicate), so only the "still processing" rule can refuse it.
  const tooSoon = await upload(alice, `/documents/${docId}/versions`, "scanned.pdf");
  check(tooSoon.status === 409 && /still being processed/.test(tooSoon.data.error), `upload during processing refused: ${tooSoon.data.error}`);
  doc = await waitIdle(alice, docId);
  check(doc.activeVersionNumber === 2, "v2 (2025) is active once ready");
  a = await ask(alice, "How many sick days do I get per year?");
  check(a.content.includes("12") && a.sources.every((s: any) => s.versionNumber === 2), `v2 answer: ${a.content}`);

  // Same file again → refused. Broken file as v3 → fails, v2 keeps answering.
  const same = await upload(alice, `/documents/${docId}/versions`, "handbook-2025.pdf");
  check(same.status === 409, `same file refused: ${same.data.error}`);
  await upload(alice, `/documents/${docId}/versions`, "damaged.pdf");
  doc = await waitIdle(alice, docId);
  check(doc.versions[0].status === "failed" && doc.activeVersionNumber === 2, `failed v3 does not replace v2 (${doc.versions[0].error})`);

  // Bob cannot see, change or delete Alice's document.
  const bobList = await call(bob, "GET", "/documents");
  check(bobList.data.documents.length === 0, "Bob sees no documents");
  const bobVersion = await upload(bob, `/documents/${docId}/versions`, "handbook-2024.pdf");
  check(bobVersion.status === 404, "Bob cannot add a version to Alice's document (404)");
  const bobDelete = await call(bob, "DELETE", `/documents/${docId}`);
  check(bobDelete.status === 404, "Bob cannot delete Alice's document (404)");
  check((await call(bob, "DELETE", "/documents/not-a-uuid")).status === 404, "malformed id → 404, not a server error");
  const bobAsk = await ask(bob, "How many sick days do I get per year?");
  check(bobAsk.answered === false, "Bob's question cannot reach Alice's handbook");

  // Alice deletes the document: everything goes, including quoted chat answers.
  const del = await call(alice, "DELETE", `/documents/${docId}`);
  check(del.status === 200 && del.data.answersRemoved === 2, `delete ok, ${del.data.answersRemoved} chat answers removed`);
  const left = await pool.query(
    `SELECT (SELECT count(*) FROM documents WHERE id = $1) AS documents,
            (SELECT count(*) FROM document_versions WHERE document_id = $1) AS versions,
            (SELECT count(*) FROM pages p JOIN document_versions v ON v.id = p.version_id WHERE v.document_id = $1) AS pages,
            (SELECT count(*) FROM chunks c JOIN users u ON u.id = c.user_id WHERE u.email = $2) AS chunks,
            (SELECT count(*) FROM message_sources WHERE document_id = $1) AS excerpts`,
    [docId, emails[0]],
  );
  const counts = left.rows[0];
  check(Object.values(counts).every((n) => n === "0"), `nothing left in the database: ${JSON.stringify(counts)}`);
  const history = (await call(alice, "GET", "/chat")).data.messages;
  const answers = history.filter((m: any) => m.role === "assistant");
  check(
    answers.every((m: any) => m.sources.length === 0 && !/\b(10|12)\b/.test(m.content)),
    "chat answers no longer contain the document's content or excerpts",
  );
  a = await ask(alice, "How many sick days do I get per year?");
  check(a.answered === false, "after delete, the question is not answerable");
} finally {
  await pool.query("DELETE FROM users WHERE email = ANY($1)", [emails]);
  await pool.end();
}
finish();
