"use client";
// "use client" = this component runs in the BROWSER, so it can use state and effects.

import { useEffect, useState } from "react";

// Address of our backend. NEXT_PUBLIC_ variables are visible in the browser,
// so only non-secret values (like this URL) may ever use that prefix.
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

type Health = { status: string; time: string };

export default function Home() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Runs once when the page opens: the frontend sends an HTTP request to the backend.
  useEffect(() => {
    fetch(`${API_URL}/api/health`)
      .then((res) => res.json() as Promise<Health>)
      .then(setHealth)
      .catch(() => setError("Cannot reach the backend. Is the server running?"));
  }, []);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-zinc-50 p-8">
      <h1 className="text-3xl font-semibold text-zinc-900">Chat With Your Documents</h1>
      <div className="rounded-lg border border-zinc-200 bg-white px-6 py-4 text-sm shadow-sm">
        {error && <p className="text-red-600">{error}</p>}
        {!error && !health && <p className="text-zinc-500">Checking backend…</p>}
        {health && (
          <p className="text-green-700">
            Backend says: <b>{health.status}</b> at {new Date(health.time).toLocaleTimeString()}
          </p>
        )}
      </div>
    </main>
  );
}
