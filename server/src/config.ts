// Reads settings from the root .env file once, and checks the required ones exist.
// Every other file imports settings from here instead of reading process.env directly.
import path from "node:path";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(import.meta.dirname, "../../.env") });

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    // Fail fast: a clear message now is better than a confusing crash later.
    throw new Error(`Missing ${name} in .env (see .env.example)`);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
  databaseUrl: required("DATABASE_URL"),
  geminiApiKey: required("GEMINI_API_KEY"),
  isProduction: process.env.NODE_ENV === "production",
};
