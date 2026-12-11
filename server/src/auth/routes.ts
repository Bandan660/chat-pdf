// Auth endpoints: sign up, log in, log out, and "who am I".
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { pool } from "../db.js";
import { SESSION_COOKIE, endSession, startSession } from "./sessions.js";
import { currentUser, requireAuth } from "./requireAuth.js";

export const authRouter = Router();

// bcrypt "cost": 2^12 rounds. Higher = slower = harder to brute-force.
const BCRYPT_COST = 12;

// Used when the email does not exist, so a failed login takes the same time
// either way. Otherwise attackers could tell which emails have accounts by timing.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", BCRYPT_COST);

// Validation: never trust what the client sends.
const credentialsSchema = z.object({
  email: z
    .email("Please enter a valid email.")
    .max(254)
    .transform((e) => e.trim().toLowerCase()),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(200, "Password is too long."),
});

// At most 10 attempts per 15 minutes PER EMAIL: stops password guessing on any account.
// Why not per IP? Requests reach us through the Next.js proxy, so every user appears
// to come from the same IP (we tested this): an IP limit would be shared by everyone.
// Trade-off: someone could lock a known email out for 15 minutes by failing on purpose.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => String(req.body?.email ?? "").trim().toLowerCase(),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many attempts. Please wait a few minutes and try again." },
});

authRouter.post("/signup", authLimiter, async (req, res) => {
  const parsed = credentialsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input." });
    return;
  }
  const { email, password } = parsed.data;
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

  try {
    const { rows } = await pool.query<{ id: string }>(
      "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id",
      [email, passwordHash],
    );
    await startSession(res, rows[0].id);
    res.status(201).json({ user: { id: rows[0].id, email } });
  } catch (err) {
    // 23505 = Postgres "unique violation": this email is already registered.
    if ((err as { code?: string }).code === "23505") {
      res.status(409).json({ error: "An account with this email already exists." });
      return;
    }
    throw err;
  }
});

authRouter.post("/login", authLimiter, async (req, res) => {
  const parsed = credentialsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input." });
    return;
  }
  const { email, password } = parsed.data;

  const { rows } = await pool.query<{ id: string; password_hash: string }>(
    "SELECT id, password_hash FROM users WHERE email = $1",
    [email],
  );
  const user = rows[0];

  // Hash the typed password and compare. Compare against DUMMY_HASH when the
  // user does not exist, so both cases take the same time.
  const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);

  if (!user || !ok) {
    // Same message for "no such email" and "wrong password": don't reveal which.
    res.status(401).json({ error: "Invalid email or password." });
    return;
  }

  await startSession(res, user.id);
  res.json({ user: { id: user.id, email } });
});

authRouter.post("/logout", async (req, res) => {
  await endSession(res, req.cookies?.[SESSION_COOKIE]);
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: currentUser(req) });
});
