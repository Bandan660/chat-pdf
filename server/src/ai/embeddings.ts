// Embeddings: turn text into a list of numbers ("a point on the meaning map").
// Texts with similar meaning get points close together, even with different words:
// "sick days" lands near "Sick leave | 12 days".
//
// We call Google's Gemini embedding API from the server only (the key never
// reaches the browser).
import { config } from "../config.js";

export const EMBEDDING_MODEL = "gemini-embedding-001";
/** How many numbers per text. Must match the vector(768) column in the database. */
export const EMBEDDING_DIMS = 768;

const API = "https://generativelanguage.googleapis.com/v1beta";
/** The API accepts at most 100 texts per batch call. */
const BATCH_SIZE = 100;
const MAX_ATTEMPTS = 6;

// The same model embeds documents and questions slightly differently: a question
// ("how many sick days?") is short and asks; a document chunk is long and tells.
// Saying which is which makes question → answer matching better.
type TaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

/** Embeds chunks of documents, in batches. Returns one vector per text, in order. */
export async function embedDocuments(texts: string[]): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    vectors.push(...(await embedBatch(texts.slice(i, i + BATCH_SIZE), "RETRIEVAL_DOCUMENT")));
  }
  return vectors;
}

/** Embeds a user's question. */
export async function embedQuery(text: string): Promise<number[]> {
  const [vector] = await embedBatch([text], "RETRIEVAL_QUERY");
  return vector;
}

async function embedBatch(texts: string[], taskType: TaskType): Promise<number[][]> {
  const body = JSON.stringify({
    requests: texts.map((text) => ({
      model: `models/${EMBEDDING_MODEL}`,
      content: { parts: [{ text }] },
      taskType,
      outputDimensionality: EMBEDDING_DIMS,
    })),
  });

  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${API}/models/${EMBEDDING_MODEL}:batchEmbedContents`, {
      method: "POST",
      // The key goes in a header, not the URL, so it never ends up in logs.
      headers: { "content-type": "application/json", "x-goog-api-key": config.geminiApiKey },
      body,
      signal: AbortSignal.timeout(60_000),
    });

    if (res.ok) {
      const data = (await res.json()) as { embeddings: { values: number[] }[] };
      if (data.embeddings?.length !== texts.length) {
        throw new Error(`Embedding API returned ${data.embeddings?.length} vectors for ${texts.length} texts`);
      }
      return data.embeddings.map((e) => normalize(e.values));
    }

    // 429 = free-tier rate limit; 5xx = Google's side. Both are worth waiting for.
    // Anything else (bad key, bad request) will not fix itself, so stop now.
    const retryable = res.status === 429 || res.status >= 500;
    const detail = await res.text();
    if (!retryable || attempt === MAX_ATTEMPTS) {
      throw new Error(`Embedding API error ${res.status}: ${detail.slice(0, 300)}`);
    }
    const waitMs = retryDelayMs(detail) ?? Math.min(2 ** attempt * 1000, 60_000);
    console.warn(`Embedding API ${res.status}, retrying in ${Math.round(waitMs / 1000)}s (attempt ${attempt})`);
    await new Promise((r) => setTimeout(r, waitMs));
  }
}

/** Google's 429 errors say how long to wait, e.g. "retryDelay": "13s". */
function retryDelayMs(errorBody: string): number | undefined {
  const match = errorBody.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/);
  return match ? Math.ceil(Number(match[1]) * 1000) + 500 : undefined;
}

/**
 * Scales a vector to length 1. Google only pre-normalizes the full 3072-number
 * version; at 768 we do it ourselves so distances are comparable.
 */
function normalize(v: number[]): number[] {
  const length = Math.hypot(...v);
  return length === 0 ? v : v.map((x) => x / length);
}

/** Cosine similarity: 1 = same meaning, 0 = unrelated. (For the demo script; the DB does this in search.) */
export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot; // both vectors are normalized, so the dot product IS the cosine
}

/** Embedding pgvector understands: '[0.1,0.2,...]'. */
export function toPgVector(v: number[]): string {
  return `[${v.join(",")}]`;
}
