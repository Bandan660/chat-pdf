"use client";
// Upload button + list of the user's documents with their processing status.

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { api, apiUpload, ApiError, type DocumentItem } from "@/lib/api";

const MAX_FILE_MB = 25; // keep in sync with the backend limit
const ACCEPT = ".pdf,.txt,.md";

export function Documents() {
  const [docs, setDocs] = useState<DocumentItem[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ type: "error" | "info"; text: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ documents: DocumentItem[] }>("/documents");
      setDocs(data.documents);
    } catch (err) {
      setMessage({ type: "error", text: err instanceof ApiError ? err.message : "Could not load documents." });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Polling: while any document is still processing, ask again every 2 seconds.
  const anyProcessing = docs?.some((d) => d.status === "processing") ?? false;
  useEffect(() => {
    if (!anyProcessing) return;
    const timer = setTimeout(load, 2000);
    return () => clearTimeout(timer);
  }, [anyProcessing, docs, load]);

  async function onFileChosen(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow choosing the same file again later
    if (!file) return;

    // Check the size here first: no point sending a huge file just to be told "no".
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      setMessage({ type: "error", text: `"${file.name}" is too large. The limit is ${MAX_FILE_MB} MB.` });
      return;
    }

    setUploading(true);
    setMessage(null);
    try {
      await apiUpload("/documents", file);
      setMessage({ type: "info", text: `"${file.name}" uploaded. Reading it now…` });
      await load();
    } catch (err) {
      setMessage({ type: "error", text: err instanceof ApiError ? err.message : "Upload failed." });
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-zinc-900">Your documents</h1>
        <button
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
        >
          {uploading ? "Uploading…" : "Upload document"}
        </button>
        <input ref={inputRef} type="file" accept={ACCEPT} onChange={onFileChosen} className="hidden" />
      </div>
      <p className="text-sm text-zinc-500">PDF, TXT or MD, up to {MAX_FILE_MB} MB.</p>

      {message && (
        <p
          role={message.type === "error" ? "alert" : "status"}
          className={`rounded-md px-3 py-2 text-sm ${
            message.type === "error" ? "bg-red-50 text-red-700" : "bg-blue-50 text-blue-700"
          }`}
        >
          {message.text}
        </p>
      )}

      {docs === null ? (
        <p className="text-zinc-500">Loading…</p>
      ) : docs.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-300 p-8 text-center text-zinc-500">
          No documents yet. Upload one to get started.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 bg-white">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0">
                {/* Text from users is shown as plain text: React escapes it, so no XSS. */}
                <p className="truncate font-medium text-zinc-900">{d.title}</p>
                <p className="text-xs text-zinc-500">
                  {d.filename} · {(d.sizeBytes / 1024 / 1024).toFixed(1)} MB
                  {d.pageCount ? ` · ${d.pageCount} page${d.pageCount > 1 ? "s" : ""}` : ""}
                </p>
                {d.status === "failed" && d.error && <p className="mt-1 text-xs text-red-600">{d.error}</p>}
              </div>
              <StatusBadge status={d.status} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StatusBadge({ status }: { status: DocumentItem["status"] }) {
  const styles = {
    processing: "bg-amber-50 text-amber-700",
    ready: "bg-green-50 text-green-700",
    failed: "bg-red-50 text-red-700",
  };
  const labels = { processing: "Processing…", ready: "Ready", failed: "Failed" };
  return (
    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}
