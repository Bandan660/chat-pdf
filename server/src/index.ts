// Backend entry point: the "kitchen" of our app.
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { config } from "./config.js"; // loads .env and checks required settings
import { authRouter } from "./auth/routes.js";
import { documentsRouter } from "./documents/routes.js";
import { chatRouter } from "./chat/routes.js";
import { recoverInterruptedProcessing } from "./documents/ingest.js";
import { UserError } from "./errors.js";

const app = express();

// When deployed behind a proxy (Render, Railway), trust it so rate limiting
// sees the real visitor IP instead of the proxy's.
if (config.isProduction) app.set("trust proxy", 1);

// CORS: browsers block requests to a different address unless the server allows it.
// We allow ONLY our own frontend, not every website on the internet.
app.use(cors({ origin: config.webOrigin, credentials: true }));

// Lets Express read JSON bodies (small limit: auth data is tiny; files come later).
app.use(express.json({ limit: "100kb" }));

// Reads the Cookie header into req.cookies, so we can find the session token.
app.use(cookieParser());

// Health check: the frontend calls it to see the backend is alive.
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", time: new Date().toISOString() });
});

// Sign up / log in / log out / who am I.
app.use("/api/auth", authRouter);

// Upload and list documents (every route inside requires login).
app.use("/api/documents", documentsRouter);
app.use("/api/chat", chatRouter);

// Unknown API route.
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found." });
});

// Error handler: any crash inside a route ends up here. We log the details on
// the server but send the user a generic message (internals can leak secrets).
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof UserError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});

app.listen(config.port, () => {
  console.log(`Server running on http://localhost:${config.port}`);
  // Uploads that were mid-processing when the server stopped can't resume
  // (we don't keep the files), so mark them failed with a clear message.
  recoverInterruptedProcessing().catch((err) => console.error("Recovery failed:", err));
});
