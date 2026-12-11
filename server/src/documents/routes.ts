// Document endpoints. Every route requires login, and every query filters by
// the logged-in user's id, so nobody can see or touch another user's documents.
import crypto from "node:crypto";
import path from "node:path";
import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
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

// POST /api/documents: upload a new document.
documentsRouter.post("/", receiveFile, async (req, res) => {
  const user = currentUser(req);
  const file = req.file;
  if (!file) throw new UserError("Please choose a file to upload.");

  const kind = detectKind(file.originalname, file.buffer);
  const sha256 = crypto.createHash("sha256").update(file.buffer).digest("hex");

  // Same file uploaded before (and still present)? Tell the user instead of duplicating it.
  const dup = await pool.query<{ title: string }>(
    `SELECT d.title FROM document_versions v JOIN documents d ON d.id = v.document_id
      WHERE v.user_id = $1 AND v.sha256 = $2 AND v.status <> 'failed' LIMIT 1`,
    [user.id, sha256],
  );
  if (dup.rows[0]) {
    throw new UserError(`You already uploaded this file as "${dup.rows[0].title}".`, 409);
  }

  const title = path.parse(file.originalname).name.slice(0, 200) || "Untitled";

  // Create the document and its first version together (one transaction).
  const client = await pool.connect();
  let documentId: string;
  let versionId: string;
  try {
    await client.query("BEGIN");
    const doc = await client.query<{ id: string }>(
      "INSERT INTO documents (user_id, title) VALUES ($1, $2) RETURNING id",
      [user.id, title],
    );
    documentId = doc.rows[0].id;
    const ver = await client.query<{ id: string }>(
      `INSERT INTO document_versions
         (document_id, user_id, version_number, filename, mime_type, size_bytes, sha256)
       VALUES ($1, $2, 1, $3, $4, $5, $6) RETURNING id`,
      [documentId, user.id, file.originalname, file.mimetype, file.size, sha256],
    );
    versionId = ver.rows[0].id;
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  // 202 Accepted = "received, still working on it". Processing continues in the
  // background; the page checks the status until it is 'ready' or 'failed'.
  res.status(202).json({ document: { id: documentId, title, status: "processing" } });
  void processVersion(versionId, kind, file.buffer);
});

// GET /api/documents: the logged-in user's documents with their latest version's status.
documentsRouter.get("/", async (req, res) => {
  const user = currentUser(req);
  const { rows } = await pool.query(
    `SELECT d.id, d.title, d.created_at AS "createdAt",
            v.version_number AS "versionNumber", v.filename, v.size_bytes AS "sizeBytes",
            v.status, v.error, v.page_count AS "pageCount"
       FROM documents d
       JOIN LATERAL (
         SELECT * FROM document_versions
          WHERE document_id = d.id
          ORDER BY version_number DESC LIMIT 1
       ) v ON true
      WHERE d.user_id = $1
      ORDER BY d.created_at DESC`,
    [user.id],
  );
  res.json({ documents: rows });
});
