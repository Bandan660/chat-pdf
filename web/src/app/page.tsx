"use client";
// Home page (the app). Only for logged-in users: it asks the backend "who am I?"
// and sends visitors without a valid session to the login page.
//
// Layout: documents sidebar on the left, chat on the right. On small screens the
// sidebar becomes a drawer opened from the chat header.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type User } from "@/lib/api";
import { Documents } from "@/components/Documents";
import { Chat } from "@/components/Chat";
import { BrandMark, LogOutIcon, Spinner, XIcon } from "@/components/icons";
import { Toasts, type ToastMessage } from "@/components/ui";

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped after a document is deleted: remounts the chat so removed answers disappear.
  const [chatKey, setChatKey] = useState(0);
  const [readyCount, setReadyCount] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    api<{ user: User }>("/auth/me")
      .then((data) => setUser(data.user))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
        else setError(err instanceof ApiError ? err.message : "Something went wrong.");
      });
  }, [router]);

  const notify = useCallback((type: ToastMessage["type"], text: string) => {
    setToasts((t) => [...t.slice(-2), { id: Date.now() + Math.random(), type, text }]);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  }

  if (error) {
    return (
      <div className="flex h-dvh items-center justify-center p-6">
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      </div>
    );
  }
  if (!user) {
    // Show nothing private until the backend has confirmed who this is.
    return (
      <div className="flex h-dvh items-center justify-center gap-3 text-sm text-zinc-500">
        <Spinner className="text-indigo-500" /> Loading your workspace…
      </div>
    );
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-zinc-50">
      {/* Backdrop behind the drawer on small screens */}
      {drawerOpen && (
        <div className="fixed inset-0 z-30 animate-fade-in bg-zinc-900/40 lg:hidden" onClick={() => setDrawerOpen(false)} />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[22rem] max-w-[88vw] flex-col border-r border-zinc-200 bg-white transition-transform duration-300 lg:static lg:translate-x-0 ${
          drawerOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
        }`}
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-zinc-100 px-5">
          <div className="flex items-center gap-2.5">
            <BrandMark size={30} />
            <span className="text-[15px] font-semibold tracking-tight text-zinc-900">Chat with your docs</span>
          </div>
          <button
            onClick={() => setDrawerOpen(false)}
            aria-label="Close documents"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 lg:hidden"
          >
            <XIcon />
          </button>
        </div>

        <Documents notify={notify} onDeleted={() => setChatKey((k) => k + 1)} onReadyCount={setReadyCount} />

        <div className="flex shrink-0 items-center gap-3 border-t border-zinc-100 px-4 py-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-semibold uppercase text-white">
            {user.email.slice(0, 1)}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm text-zinc-700" title={user.email}>
            {user.email}
          </span>
          <button
            onClick={logout}
            title="Log out"
            aria-label="Log out"
            className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <LogOutIcon size={17} />
          </button>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <Chat key={chatKey} readyCount={readyCount} onOpenDocuments={() => setDrawerOpen(true)} notify={notify} />
      </main>

      <Toasts toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
