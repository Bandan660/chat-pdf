// Quick health check of the database setup. Run with: npm run db:check -w server
import { pool } from "./db.js";

async function check() {
  const tables = await pool.query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1",
  );
  console.log("tables:  ", tables.rows.map((r) => r.table_name).join(", ") || "(none)");

  const ext = await pool.query<{ extversion: string }>(
    "SELECT extversion FROM pg_extension WHERE extname = 'vector'",
  );
  console.log(
    "pgvector:",
    ext.rows[0] ? `installed (v${ext.rows[0].extversion})` : "NOT installed: run CREATE EXTENSION vector;",
  );
}

check()
  .catch((err) => {
    console.error("Database check failed:", err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
