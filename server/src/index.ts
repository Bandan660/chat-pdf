// Backend entry point: the "kitchen" of our app.
import express from "express";
import cors from "cors";
import { config } from "./config.js"; // loads .env and checks required settings

const app = express();
const PORT = config.port;
const WEB_ORIGIN = config.webOrigin;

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
