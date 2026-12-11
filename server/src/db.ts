// One shared connection "pool" to Postgres.
// A pool keeps a few connections open and reuses them, because opening a new
// connection for every query is slow (especially to a cloud database like Neon).
import pg from "pg";
import { config } from "./config.js";

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 5,
});
