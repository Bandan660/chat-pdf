// Retrieval: given a question, find the chunks most likely to contain the answer.
//
// Two searches run side by side, then their rankings are merged:
// 1. Meaning search (pgvector): finds "sick days" → "Sick leave | 12", even with
//    different words. Weak at exact codes, names and numbers ("form HR-27").
// 2. Keyword search (Postgres full-text): finds exact words. Weak at synonyms.
// Each covers the other's blind spot ("hybrid search").
//
// Two rules are enforced HERE, in SQL, never left to the caller or the AI:
// - Privacy: only chunks whose user_id is the logged-in user.
// - Only the active version: a chunk counts only if its version is the one its
//   document currently points to (documents.active_version_id).
import { pool } from "../db.js";
import { embedQuery, toPgVector } from "../ai/embeddings.js";

export type SearchHit = {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  versionNumber: number;
  pageNumber: number;
  heading: string | null;
  kind: "text" | "table";
  content: string;
  /** Meaning similarity, 0–1 (1 = same meaning). Used later to judge evidence. */
  similarity: number;
  /** Whether keyword search also found this chunk. */
  keywordMatch: boolean;
  /** Merged rank score (higher = better). */
  score: number;
};

export type SearchOptions = {
  /** Only search these documents (still filtered to the user's own). */
  documentIds?: string[];
  /** How many chunks to return. */
  limit?: number;
};

/** How many candidates each search contributes before merging. */
const CANDIDATES = 20;
/**
 * Reciprocal Rank Fusion constant. Each list adds 1/(K + rank) for a chunk:
 * rank 1 → 1/61, rank 2 → 1/62 … A chunk near the top of BOTH lists wins. Using
 * ranks (not raw scores) means we never have to compare a cosine similarity with
 * a keyword score, which are on different scales. 60 is the standard value.
 */
const RRF_K = 60;

export async function searchChunks(
  userId: string,
  question: string,
  { documentIds, limit = 8 }: SearchOptions = {},
): Promise<SearchHit[]> {
  const queryVector = toPgVector(await embedQuery(question));

  const { rows } = await pool.query(
    `WITH active AS (
       -- The only chunks this search may ever see: mine, and from active versions.
       SELECT c.*, d.id AS document_id, d.title AS document_title, v.version_number
         FROM chunks c
         JOIN documents d ON d.active_version_id = c.version_id
         JOIN document_versions v ON v.id = c.version_id
        WHERE c.user_id = $1 AND d.user_id = $1
          AND ($4::uuid[] IS NULL OR d.id = ANY($4::uuid[]))
     ),
     q AS (
       -- Keyword query with OR between words: "how many sick days" → sick | day.
       -- (plainto_tsquery joins words with AND, which a question rarely fully matches;
       -- ranking still favours chunks that contain more of the words.)
       SELECT replace(plainto_tsquery('english', $3)::text, '&', '|')::tsquery AS query
     ),
     by_meaning AS (
       SELECT id, row_number() OVER (ORDER BY embedding <=> $2::vector) AS rank
         FROM active
        ORDER BY embedding <=> $2::vector
        LIMIT ${CANDIDATES}
     ),
     by_keyword AS (
       SELECT id, row_number() OVER (ORDER BY ts_rank_cd(tsv, q.query) DESC) AS rank
         FROM active, q
        WHERE q.query::text <> '' AND tsv @@ q.query
        ORDER BY ts_rank_cd(tsv, q.query) DESC
        LIMIT ${CANDIDATES}
     ),
     fused AS (
       SELECT coalesce(m.id, k.id) AS id,
              coalesce(1.0 / (${RRF_K} + m.rank), 0) + coalesce(1.0 / (${RRF_K} + k.rank), 0) AS score,
              k.id IS NOT NULL AS keyword_match
         FROM by_meaning m
         FULL OUTER JOIN by_keyword k ON k.id = m.id
     )
     SELECT a.id AS "chunkId", a.document_id AS "documentId", a.document_title AS "documentTitle",
            a.version_number AS "versionNumber", a.page_number AS "pageNumber",
            a.heading, a.kind, a.content,
            1 - (a.embedding <=> $2::vector) AS similarity,
            f.keyword_match AS "keywordMatch", f.score
       FROM fused f
       JOIN active a ON a.id = f.id
      ORDER BY f.score DESC
      LIMIT $5`,
    [userId, queryVector, question, documentIds?.length ? documentIds : null, limit],
  );

  return rows.map((r) => ({ ...r, similarity: Number(r.similarity), score: Number(r.score) }));
}
