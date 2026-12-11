// Backend entry point: the "kitchen" of our app.
import path from "node:path";
import dotenv from "dotenv";
import express from "express";
import cors from "cors";

// Load secrets from the .env file in the project root (two folders up from src/).
dotenv.config({ path: path.resolve(import.meta.dirname, "../../.env") });

const app = express();
const PORT = Number(process.env.PORT ?? 4000);
const WEB_ORIGIN = process.env.WEB_ORIGIN ?? "http://localhost:3000";

// CORS: browsers block requests to a different address unless the server allows it.
// We allow ONLY our own frontend, not every website on the internet.
app.use(cors({ origin: WEB_ORIGIN, credentials: true }));

// Lets Express read JSON sent in request bodies.
app.use(express.json());

// Our first endpoint. The frontend calls it to check the backend is alive.
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", time: new Date().toISOString() });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
