// Demo: see embeddings work. Embeds a few handbook-style chunks and questions,
// then shows how close each question is to each chunk (1 = same meaning).
// Run: npm run embed:demo -w server
import { embedDocuments, embedQuery, cosineSimilarity, EMBEDDING_DIMS } from "../src/ai/embeddings.js";

const chunks = [
  "Leave entitlements\n| Leave type | Days per year |\n| Annual leave | 24 |\n| Sick leave | 10 |",
  "Travel expenses\n| Item | Limit |\n| Hotel per night | 150 |\n| Meals per day | 40 |",
  "Remote work: employees may work from home up to 2 days per week with manager approval.",
];
const questions = [
  "How many sick days do I get?",
  "What is the hotel budget when travelling?",
  "Can I work from home?",
  "What is the capital of France?",
];

const chunkVectors = await embedDocuments(chunks);
console.log(`Each text became ${chunkVectors[0].length} numbers (expected ${EMBEDDING_DIMS}).`);
console.log(`First 5 numbers of chunk 1: ${chunkVectors[0].slice(0, 5).map((x) => x.toFixed(3)).join(", ")} ...\n`);

for (const q of questions) {
  const qv = await embedQuery(q);
  const scores = chunkVectors.map((cv, i) => ({ i, score: cosineSimilarity(qv, cv) }));
  scores.sort((a, b) => b.score - a.score);
  console.log(`Q: ${q}`);
  for (const { i, score } of scores) {
    console.log(`   ${score.toFixed(3)}  ${chunks[i].split("\n")[0].slice(0, 60)}`);
  }
  console.log();
}
