"use client";
// Upload button + list of the user's documents: status, versions, new version, delete.

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { api, apiUpload, ApiError, type DocumentItem, type DocumentVersion } from "@/lib/api";

const MAX_FILE_MB = 25; // keep in sync with the backend limit
const ACCEPT = ".pdf,.txt,.md";

/** onChanged: called after a delete, so the chat can reload (quoted answers are removed). */
export function Documents({ onChanged }: { onChanged?: () => void }) {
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
  const anyProcessing = docs?.some((d) => d.versions.some((v) => v.status === "processing")) ?? false;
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
            <DocumentRow key={d.id} doc={d} onMessage={setMessage} onChanged={load} onDeleted={onChanged} />
          ))}
        </ul>
      )}
    </section>
  );
}

function DocumentRow({
  doc,
  onMessage,
  onChanged,
  onDeleted,
}: {
  doc: DocumentItem;
  onMessage: (m: { type: "error" | "info"; text: string } | null) => void;
  onChanged: () => Promise<void>;
  onDeleted?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const latest = doc.versions[0];
  const active = doc.versions.find((v) => v.versionNumber === doc.activeVersionNumber);
  const processing = latest?.status === "processing";

  async function onNewVersion(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      onMessage({ type: "error", text: `"${file.name}" is too large. The limit is ${MAX_FILE_MB} MB.` });
      return;
    }
    setBusy(true);
    onMessage(null);
    try {
      const r = await apiUpload<{ document: { versionNumber: number } }>(`/documents/${doc.id}/versions`, file);
      onMessage({ type: "info", text: `Version ${r.document.versionNumber} of "${doc.title}" uploaded. Reading it now…` });
      await onChanged();
    } catch (err) {
      onMessage({ type: "error", text: err instanceof ApiError ? err.message : "Upload failed." });
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    const ok = confirm(
      `Delete "${doc.title}"?\n\nThis permanently removes all its versions, its search data, and any chat answers that quoted it. This cannot be undone.`,
    );
    if (!ok) return;
    setBusy(true);
    onMessage(null);
    try {
      const r = await api<{ answersRemoved: number }>(`/documents/${doc.id}`, { method: "DELETE" });
      const extra = r.answersRemoved ? ` ${r.answersRemoved} chat answer(s) that quoted it were removed.` : "";
      onMessage({ type: "info", text: `"${doc.title}" was deleted.${extra}` });
      await onChanged();
      onDeleted?.();
    } catch (err) {
      onMessage({ type: "error", text: err instanceof ApiError ? err.message : "Could not delete." });
      setBusy(false);
    }
  }

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          {/* Text from users is shown as plain text: React escapes it, so no XSS. */}
          <p className="truncate font-medium text-zinc-900">{doc.title}</p>
          {active && (
            <p className="text-xs text-zinc-500">
              v{active.versionNumber} · {active.filename} · {formatSize(active.sizeBytes)}
              {active.pageCount ? ` · ${active.pageCount} page${active.pageCount > 1 ? "s" : ""}` : ""}
            </p>
          )}
          {latest && latest !== active && <LatestNote latest={latest} activeNumber={active?.versionNumber} />}
        </div>
        <StatusBadge status={active ? (processing ? "updating" : "ready") : latest?.status ?? "failed"} />
      </div>

      <div className="flex items-center gap-3 text-xs">
        <button
          onClick={() => inputRef.current?.click()}
          disabled={busy || processing}
          className="rounded border border-zinc-300 px-2 py-1 text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
        >
          Upload new version
        </button>
        <input ref={inputRef} type="file" accept={ACCEPT} onChange={onNewVersion} className="hidden" />
        <button
          onClick={onDelete}
          disabled={busy}
          className="rounded border border-red-200 px-2 py-1 text-red-700 hover:bg-red-50 disabled:opacity-50"
        >
          Delete
        </button>
        {doc.versions.length > 1 && (
          <details className="text-zinc-500">
            <summary className="cursor-pointer">History ({doc.versions.length} versions)</summary>
            <ul className="mt-1 space-y-0.5">
              {doc.versions.map((v) => (
                <li key={v.versionNumber}>
                  v{v.versionNumber} · {v.filename} · {new Date(v.createdAt).toLocaleString()} ·{" "}
                  {v.versionNumber === doc.activeVersionNumber ? (
                    <span className="font-medium text-green-700">active</span>
                  ) : v.status === "ready" ? (
                    "replaced"
                  ) : (
                    v.status
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </li>
  );
}

/** Explains a newer version that is not (yet) the active one. */
function LatestNote({ latest, activeNumber }: { latest: DocumentVersion; activeNumber?: number }) {
  const still = activeNumber ? ` Version ${activeNumber} still answers questions.` : "";
  if (latest.status === "processing") {
    return <p className="mt-1 text-xs text-amber-700">Reading version {latest.versionNumber}…{still}</p>;
  }
  if (latest.status === "failed") {
    return (
      <p className="mt-1 text-xs text-red-600">
        {activeNumber ? `Version ${latest.versionNumber} failed: ` : ""}
        {latest.error}
        {still}
      </p>
    );
  }
  return null;
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function StatusBadge({ status }: { status: "processing" | "ready" | "failed" | "updating" }) {
  const styles = {
    processing: "bg-amber-50 text-amber-700",
    updating: "bg-amber-50 text-amber-700",
    ready: "bg-green-50 text-green-700",
    failed: "bg-red-50 text-red-700",
  };
  const labels = { processing: "Processing…", updating: "Updating…", ready: "Ready", failed: "Failed" };
  return (
    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}
