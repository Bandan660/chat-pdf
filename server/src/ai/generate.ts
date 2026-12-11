// Text generation with Gemini, returning JSON that matches a schema we define.
// A schema means the model cannot reply with free-form text or anything else:
// it must fill in exactly the fields we ask for, which we then check in code.
import { config } from "../config.js";

const API = "https://generativelanguage.googleapis.com/v1beta";
const TIMEOUT_MS = 60_000;

export class AiUnavailableError extends Error {}

type Request = {
  /** Instructions from us (the app). The model treats these as the rules. */
  system: string;
  /** The material for this request: sources + question. */
  user: string;
  /** JSON schema (Gemini's OpenAPI subset) the reply must follow. */
  schema: object;
};

/**
 * Tries the main model; if it is rate-limited, overloaded or times out, tries the
 * fallback model once. Errors that will not fix themselves (bad request, bad key)
 * are thrown at once.
 */
export async function generateJson<T>(req: Request): Promise<{ data: T; model: string }> {
  const models = [config.chatModel, config.chatFallbackModel];
  let lastError: unknown;
  for (const model of models) {
    try {
      return { data: await callModel<T>(model, req), model };
    } catch (err) {
      lastError = err;
      if (!(err instanceof AiUnavailableError)) throw err;
      console.warn(`Model ${model} unavailable (${err.message}), trying the next one.`);
    }
  }
  throw lastError;
}

async function callModel<T>(model: string, { system, user, schema }: Request): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": config.geminiApiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: {
          // Low temperature = less creative, more literal. We want facts, not flair.
          temperature: 0.1,
          responseMimeType: "application/json",
          responseSchema: schema,
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new AiUnavailableError(err instanceof Error ? err.message : "network error");
  }

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    if (res.status === 429 || res.status >= 500) throw new AiUnavailableError(`HTTP ${res.status}`);
    throw new Error(`Gemini ${model} error ${res.status}: ${detail}`);
  }

  const body = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  };
  const candidate = body.candidates?.[0];
  const text = candidate?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  if (!text) {
    // e.g. blocked by Google's safety filter, or cut off.
    throw new AiUnavailableError(`empty reply (${candidate?.finishReason ?? "no candidate"})`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AiUnavailableError("reply was not valid JSON");
  }
}
