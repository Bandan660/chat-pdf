// Login sessions: the "cinema ticket" that proves who you are on every request.
import crypto from "node:crypto";
import type { Response } from "express";
import { pool } from "../db.js";
import { config } from "../config.js";

export const SESSION_COOKIE = "sid";
const SESSION_DAYS = 30;

// We store only a SHA-256 hash of the token. The real token exists only in the
// user's browser cookie, so a leaked sessions table cannot be used to log in.
function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export type SessionUser = { id: string; email: string };

/** Creates a session for the user and puts its token in a cookie. */
export async function startSession(res: Response, userId: string): Promise<void> {
  const token = crypto.randomBytes(32).toString("base64url"); // 256 random bits: unguessable
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  await pool.query("INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)", [
    hashToken(token),
    userId,
    expiresAt,
  ]);

  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true, // page JavaScript cannot read it
    sameSite: "lax", // other sites cannot silently use it
    secure: config.isProduction, // HTTPS only in production
    expires: expiresAt,
    path: "/",
  });
}

/** Looks up the user for a token. Returns null if the token is unknown or expired. */
export async function findSessionUser(token: string): Promise<SessionUser | null> {
  const { rows } = await pool.query<SessionUser>(
    `SELECT u.id, u.email
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.id = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

/** Logs out: deletes the session row, so the token stops working immediately. */
export async function endSession(res: Response, token: string | undefined): Promise<void> {
  if (token) {
    await pool.query("DELETE FROM sessions WHERE id = $1", [hashToken(token)]);
  }
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}
