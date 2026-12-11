// Backend entry point: the "kitchen" of our app.
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { config } from "./config.js"; // loads .env and checks required settings
import { authRouter } from "./auth/routes.js";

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

// Unknown API route.
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found." });
});

// Error handler: any crash inside a route ends up here. We log the details on
// the server but send the user a generic message (internals can leak secrets).
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});

app.listen(config.port, () => {
  console.log(`Server running on http://localhost:${config.port}`);
});
