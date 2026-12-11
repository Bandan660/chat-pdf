import type { NextConfig } from "next";

// Where the Express backend runs. Read on the Next.js SERVER only (no NEXT_PUBLIC_
// prefix), so the browser never needs to know it.
const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  // Proxy: the browser calls /api/... on the frontend's own address, and Next.js
  // forwards it to the backend. Same site for the browser = login cookies keep
  // working after deployment, when frontend and backend live on different domains.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
