// Tests for the chunker. Run with: npm test -w server
import { test } from "node:test";
import assert from "node:assert/strict";
import { chunkPages, MAX_PIECE_CHARS, OVERLAP_CHARS } from "./chunk.js";

const MAX_CHUNK = MAX_PIECE_CHARS + OVERLAP_CHARS + 2;

// A long table: header + 60 rows (~2,500 characters).
const header = "| Employee ID | Department | Annual leave | Sick leave |";
const rows = Array.from({ length: 60 }, (_, i) => `| E${1000 + i} | Department ${i % 7} | ${20 + (i % 6)} days | ${8 + (i % 4)} days |`);
// Long prose: 40 different sentences.
const prose = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} explains rule ${i} of the travel policy in some detail.`).join(" ");

test("a long table is split between rows, with the header repeated in every part", () => {
  const chunks = chunkPages([`Leave by employee\n\n${[header, ...rows].join("\n")}`]);
  const tableChunks = chunks.filter((c) => c.kind === "table");
  assert.ok(tableChunks.length >= 2, "the long table should need several chunks");

  for (const c of tableChunks) {
    assert.ok(c.content.includes(header), "every table part starts with the header row");
    for (const line of c.content.split("\n").filter((l) => l.startsWith("|"))) {
      assert.match(line, /^\| .* \|$/, `row cut in half: "${line}"`);
    }
  }
  // Every row appears exactly once: nothing lost, nothing duplicated.
  for (const row of rows) {
    const count = tableChunks.filter((c) => c.content.includes(row)).length;
    assert.equal(count, 1, `row "${row}" appears ${count} times`);
  }
});

test("chunks stay within the size limit", () => {
  const chunks = chunkPages([prose, [header, ...rows].join("\n"), "x".repeat(5000)]);
  for (const c of chunks) {
    assert.ok(c.content.length <= MAX_CHUNK, `chunk of ${c.content.length} characters`);
  }
});

test("chunks never cross pages, and keep the right page number", () => {
  const chunks = chunkPages(["Alpha text on the first page.", "Beta text on the second page."]);
  assert.deepEqual(
    chunks.map((c) => [c.pageNumber, c.content]),
    [
      [1, "Alpha text on the first page."],
      [2, "Beta text on the second page."],
    ],
  );
});

test("consecutive prose chunks overlap", () => {
  const chunks = chunkPages([prose]);
  assert.ok(chunks.length >= 2);
  for (let i = 1; i < chunks.length; i++) {
    const firstSentence = chunks[i].content.split(". ")[0];
    assert.ok(chunks[i - 1].content.includes(firstSentence), `chunk ${i} does not start with text from chunk ${i - 1}`);
  }
});

test("chunks remember the heading above them, also on the next page", () => {
  const chunks = chunkPages([
    "Leave entitlements\n\n| Leave type | Days |\n| Annual leave | 24 days |",
    "| Sick leave | 10 days |\n| Parental leave | 16 weeks |",
  ]);
  assert.equal(chunks[0].heading, "Leave entitlements");
  assert.equal(chunks[1].heading, "Leave entitlements", "the section continues on page 2");
  assert.equal(chunks[0].kind, "table");
});

test("markdown headings are recognised", () => {
  const chunks = chunkPages(["# Expenses\nHotels are paid up to 150 USD per night."]);
  assert.equal(chunks[0].heading, "Expenses");
});

test("page labels like 'Page 3' are dropped", () => {
  const chunks = chunkPages(["Real content here.\n\nPage 3"]);
  assert.equal(chunks.length, 1);
  assert.ok(!chunks[0].content.includes("Page 3"));
});

test("no text is lost, even a huge sentence with no full stop", () => {
  const words = Array.from({ length: 900 }, (_, i) => `word${i}`);
  const chunks = chunkPages([words.join(" ")]);
  const all = chunks.map((c) => c.content).join(" ");
  for (const w of words) assert.ok(all.includes(w), `${w} is missing`);
});

test("text without spaces (like Japanese) is still split", () => {
  const japanese = "従業員は年間二十四日の有給休暇を取得できます".repeat(100); // ~2,200 chars, no spaces
  const chunks = chunkPages([japanese]);
  assert.ok(chunks.length >= 2);
  assert.equal(chunks.map((c) => c.content).join(""), japanese, "no characters lost or added");
});

test("empty pages produce no chunks", () => {
  assert.deepEqual(chunkPages(["", "   ", "Page 2"]), []);
});
