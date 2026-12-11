"use client";
// Home page. Only for logged-in users: it asks the backend "who am I?"
// and sends visitors without a valid session to the login page.

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, ApiError, type User } from "@/lib/api";
import { Documents } from "@/components/Documents";
import { Chat } from "@/components/Chat";

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped after a document is deleted: remounts the chat so removed answers disappear.
  const [chatKey, setChatKey] = useState(0);

  useEffect(() => {
    api<{ user: User }>("/auth/me")
      .then((data) => setUser(data.user))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
        else setError(err instanceof ApiError ? err.message : "Something went wrong.");
      });
  }, [router]);

  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  }

  if (error) {
    return <p className="p-8 text-red-700">{error}</p>;
  }
  if (!user) {
    // Show nothing private until the backend has confirmed who this is.
    return <p className="p-8 text-zinc-500">Loading…</p>;
  }

  return (
    <div className="min-h-screen bg-zinc-50">
      <header className="flex items-center justify-between border-b border-zinc-200 bg-white px-6 py-3">
        <span className="font-semibold text-zinc-900">Chat With Your Documents</span>
        <div className="flex items-center gap-4 text-sm">
          <span className="text-zinc-600">{user.email}</span>
          <button onClick={logout} className="rounded-md border border-zinc-300 px-3 py-1 hover:bg-zinc-100">
            Log out
          </button>
        </div>
      </header>
      {/* Documents on the left, chat on the right (stacked on small screens). */}
      <main className="mx-auto grid max-w-7xl gap-6 p-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Documents onChanged={() => setChatKey((k) => k + 1)} />
        <Chat key={chatKey} />
      </main>
    </div>
  );
}
