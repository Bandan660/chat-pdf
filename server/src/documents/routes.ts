// Document endpoints. Every route requires login, and every query filters by
// the logged-in user's id, so nobody can see or touch another user's documents.
import crypto from "node:crypto";
import path from "node:path";
import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import { pool } from "../db.js";
import { UserError } from "../errors.js";
import { currentUser, requireAuth } from "../auth/requireAuth.js";
import { processVersion, type FileKind } from "./ingest.js";

export const documentsRouter = Router();
documentsRouter.use(requireAuth);

const MAX_FILE_MB = 25;

// multer reads "multipart/form-data" uploads. memoryStorage = keep the file in RAM:
// we only read its text and never save the original file anywhere.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 1 },
  defParamCharset: "utf8", // keep non-English filenames like "résumé.pdf" intact
});

// Runs multer and turns its errors (e.g. file too large) into clear messages.
function receiveFile(req: Request, res: Response, next: NextFunction) {
  upload.single("file")(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return next(new UserError(`File is too large. The limit is ${MAX_FILE_MB} MB.`, 413));
    }
    if (err instanceof multer.MulterError) {
      return next(new UserError("Please upload one file at a time.", 400));
    }
    next(err);
  });
}

/** Works out the file type from its CONTENT, not just its name. */
function detectKind(filename: string, buffer: Buffer): FileKind {
  const ext = path.extname(filename).toLowerCase();

  if (ext === ".pdf") {
    // Every real PDF starts with the bytes "%PDF-".
    if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
      throw new UserError("This file is named .pdf but is not a valid PDF.", 415);
    }
    return "pdf";
  }

  if (ext === ".txt" || ext === ".md") {
    try {
      // fatal: true = throw if the bytes are not valid UTF-8 text (e.g. a binary file).
      new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      throw new UserError("This file is not readable text (UTF-8).", 415);
    }
    return "text";
  }

  throw new UserError("Only PDF, TXT and MD files are supported.", 415);
}

/** Checks the logged-in user owns this document. Anything else is "not found". */
async function findOwnDocument(userId: string, rawId: string): Promise<{ id: string; title: string }> {
  // A malformed id is simply "not found" (and never reaches Postgres as a bad uuid).
  const id = z.uuid().safeParse(rawId);
  if (!id.success) throw new UserError("Document not found.", 404);
  const { rows } = await pool.query<{ id: string; title: string }>(
    "SELECT id, title FROM documents WHERE id = $1 AND user_id = $2",
    [id.data, userId],
  );
  // 404, not 403: we don't even confirm that someone else's document exists.
  if (!rows[0]) throw new UserError("Document not found.", 404);
  return rows[0];
}

/**
 * Saves a new version row (version 1 of a new document, or the next version of an
 * existing one) and starts processing it in the background. Until it is ready,
 * the previous version keeps answering questions; if it fails, it never replaces it.
 */
async function startVersion(
  userId: string,
  file: Express.Multer.File,
  existing?: { id: string; title: string },
): Promise<{ documentId: string; title: string; versionNumber: number }> {
  const kind = detectKind(file.originalname, file.buffer);
  const sha256 = crypto.createHash("sha256").update(file.buffer).digest("hex");

  // Same file uploaded before (and still present)? Tell the user instead of duplicating it.
  const dup = await pool.query<{ title: string; document_id: string; version_number: number }>(
    `SELECT d.title, v.document_id, v.version_number
       FROM document_versions v JOIN documents d ON d.id = v.document_id
      WHERE v.user_id = $1 AND v.sha256 = $2 AND v.status <> 'failed' LIMIT 1`,
    [userId, sha256],
  );
  if (dup.rows[0]) {
    const d = dup.rows[0];
    throw new UserError(
      d.document_id === existing?.id
        ? `This file is the same as version ${d.version_number}.`
        : `You already uploaded this file as "${d.title}".`,
      409,
    );
  }

  const client = await pool.connect();
  let documentId: string;
  let versionId: string;
  let versionNumber: number;
  let title: string;
  try {
    await client.query("BEGIN");
    if (existing) {
      documentId = existing.id;
      title = existing.title;
      // Lock the document row so two uploads at once can't both pass the check below.
      await client.query("SELECT 1 FROM documents WHERE id = $1 FOR UPDATE", [documentId]);
      const busy = await client.query(
        "SELECT 1 FROM document_versions WHERE document_id = $1 AND status = 'processing'",
        [documentId],
      );
      if (busy.rows[0]) {
        throw new UserError("A new version of this document is still being processed. Please wait for it to finish.", 409);
      }
    } else {
      title = path.parse(file.originalname).name.slice(0, 200) || "Untitled";
      const doc = await client.query<{ id: string }>(
        "INSERT INTO documents (user_id, title) VALUES ($1, $2) RETURNING id",
        [userId, title],
      );
      documentId = doc.rows[0].id;
    }
    const ver = await client.query<{ id: string; version_number: number }>(
      `INSERT INTO document_versions
         (document_id, user_id, version_number, filename, mime_type, size_bytes, sha256)
       VALUES ($1, $2,
               (SELECT coalesce(max(version_number), 0) + 1 FROM document_versions WHERE document_id = $1),
               $3, $4, $5, $6)
       RETURNING id, version_number`,
      [documentId, userId, file.originalname, file.mimetype, file.size, sha256],
    );
    versionId = ver.rows[0].id;
    versionNumber = ver.rows[0].version_number;
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  void processVersion(versionId, kind, file.buffer);
  return { documentId, title, versionNumber };
}

// POST /api/documents: upload a new document (its version 1).
documentsRouter.post("/", receiveFile, async (req, res) => {
  const user = currentUser(req);
  if (!req.file) throw new UserError("Please choose a file to upload.");
  const v = await startVersion(user.id, req.file);
  // 202 Accepted = "received, still working on it". The page checks the status
  // until it is 'ready' or 'failed'.
  res.status(202).json({ document: { id: v.documentId, title: v.title, versionNumber: v.versionNumber, status: "processing" } });
});

// POST /api/documents/:id/versions: upload a newer version of one of my documents.
documentsRouter.post("/:id/versions", receiveFile, async (req, res) => {
  const user = currentUser(req);
  const doc = await findOwnDocument(user.id, String(req.params.id));
  if (!req.file) throw new UserError("Please choose a file to upload.");
  const v = await startVersion(user.id, req.file, doc);
  res.status(202).json({ document: { id: v.documentId, title: v.title, versionNumber: v.versionNumber, status: "processing" } });
});

// GET /api/documents: my documents, each with its active version and version history.
documentsRouter.get("/", async (req, res) => {
  const user = currentUser(req);
  const { rows } = await pool.query(
    `SELECT d.id, d.title, d.created_at AS "createdAt",
            a.version_number AS "activeVersionNumber", a.page_count AS "pageCount",
            (SELECT json_agg(json_build_object(
                      'versionNumber', v.version_number, 'filename', v.filename, 'sizeBytes', v.size_bytes,
                      'status', v.status, 'error', v.error, 'pageCount', v.page_count,
                      'createdAt', v.created_at) ORDER BY v.version_number DESC)
               FROM document_versions v WHERE v.document_id = d.id AND v.user_id = $1) AS versions
       FROM documents d
       LEFT JOIN document_versions a ON a.id = d.active_version_id
      WHERE d.user_id = $1
      ORDER BY d.created_at DESC`,
    [user.id],
  );
  res.json({ documents: rows });
});

export const REMOVED_ANSWER = "This answer was removed because a document it quoted was deleted.";

/**
 * DELETE /api/documents/:id: delete means gone. In one transaction:
 * - chat answers that quoted this document lose their text (it contained the
 *   document's content) and are replaced by a short note;
 * - the document row is deleted, which cascades to every version, page, chunk
 *   and embedding, and to the saved citation excerpts.
 * The original file was never stored, so there is nothing else to remove.
 */
documentsRouter.delete("/:id", async (req, res) => {
  const user = currentUser(req);
  const doc = await findOwnDocument(user.id, String(req.params.id));

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const redacted = await client.query(
      `UPDATE messages SET content = $3, answered = false
        WHERE user_id = $2
          AND id IN (SELECT message_id FROM message_sources WHERE document_id = $1)`,
      [doc.id, user.id, REMOVED_ANSWER],
    );
    // Other sources of those answers would now cite a removed answer: drop them too.
    await client.query(
      `DELETE FROM message_sources
        WHERE message_id IN (SELECT id FROM messages WHERE user_id = $1 AND content = $2)`,
      [user.id, REMOVED_ANSWER],
    );
    await client.query("DELETE FROM documents WHERE id = $1 AND user_id = $2", [doc.id, user.id]);
    await client.query("COMMIT");
    res.json({ deleted: true, answersRemoved: redacted.rowCount });
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
});
