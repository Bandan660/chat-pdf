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
  experimental: {
    // Next.js buffers proxied request bodies and silently cuts them at 10 MB by default,
    // which broke uploads above 10 MB (found by testing). Allow more than the backend's
    // 25 MB file limit, so the backend can give its own clear "too large" message.
    // (The upload page also checks the size before sending.)
    proxyClientMaxBodySize: "30mb",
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
