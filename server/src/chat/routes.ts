// Chat API. Every route requires login and touches only the logged-in user's rows.
//   GET    /api/chat  → the conversation so far (with sources)
//   POST   /api/chat  → ask a question; returns the saved question + answer
//   DELETE /api/chat  → clear the conversation
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { pool } from "../db.js";
import { requireAuth, currentUser } from "../auth/requireAuth.js";
import { UserError } from "../errors.js";
import { AiUnavailableError } from "../ai/generate.js";
import { answerQuestion, type Answer } from "./answer.js";

export const chatRouter = Router();
chatRouter.use(requireAuth);

// The free AI tier has small per-minute limits shared by all users, so one user
// cannot use them all up.
const askLimiter = rateLimit({
  windowMs: 60_000,
  limit: 8,
  keyGenerator: (req) => currentUser(req).id,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many questions in a minute. Please wait a moment." },
});

const askBody = z.object({
  question: z.string().trim().min(1, "Please type a question.").max(1000, "Please keep questions under 1,000 characters."),
  documentIds: z.array(z.uuid()).max(50).optional(),
});

chatRouter.get("/", async (req, res) => {
  const user = currentUser(req);
  const { rows } = await pool.query(
    `SELECT m.id, m.role, m.content, m.answered, m.created_at AS "createdAt",
            coalesce(json_agg(json_build_object(
              'number', s.source_number, 'documentId', s.document_id, 'documentTitle', s.document_title,
              'versionNumber', s.version_number, 'pageNumber', s.page_number,
              'heading', s.heading, 'excerpt', s.excerpt) ORDER BY s.source_number)
              FILTER (WHERE s.message_id IS NOT NULL), '[]') AS sources
       FROM messages m
       LEFT JOIN message_sources s ON s.message_id = m.id
      WHERE m.user_id = $1
      GROUP BY m.id
      ORDER BY m.created_at, m.role DESC`,
    [user.id],
  );
  res.json({ messages: rows });
});

chatRouter.post("/", askLimiter, async (req, res) => {
  const user = currentUser(req);
  const parsed = askBody.safeParse(req.body);
  if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
  const { question, documentIds } = parsed.data;

  let answer: Answer;
  try {
    answer = await answerQuestion(user.id, question, documentIds);
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      throw new UserError("The AI service is busy right now. Please try again in a minute.", 503);
    }
    throw err;
  }

  // Save question + answer + sources together.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const q = await client.query(
      `INSERT INTO messages (user_id, role, content) VALUES ($1, 'user', $2)
       RETURNING id, role, content, answered, created_at AS "createdAt"`,
      [user.id, question],
    );
    const a = await client.query(
      `INSERT INTO messages (user_id, role, content, answered, created_at)
       VALUES ($1, 'assistant', $2, $3, $4::timestamptz + interval '1 millisecond')
       RETURNING id, role, content, answered, created_at AS "createdAt"`,
      [user.id, answer.content, answer.answered, q.rows[0].createdAt],
    );
    for (const s of answer.sources) {
      await client.query(
        `INSERT INTO message_sources (message_id, source_number, document_id, chunk_id,
           document_title, version_number, page_number, heading, excerpt)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [a.rows[0].id, s.number, s.documentId, s.chunkId, s.documentTitle, s.versionNumber,
         s.pageNumber, s.heading, s.excerpt],
      );
    }
    await client.query("COMMIT");
    const sources = answer.sources.map(({ chunkId: _, ...s }) => s);
    res.status(201).json({ messages: [{ ...q.rows[0], sources: [] }, { ...a.rows[0], sources }] });
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
});

chatRouter.delete("/", async (req, res) => {
  const user = currentUser(req);
  await pool.query("DELETE FROM messages WHERE user_id = $1", [user.id]);
  res.status(204).end();
});
