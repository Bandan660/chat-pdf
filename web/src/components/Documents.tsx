"use client";
// Sidebar: upload area (click or drag & drop) + the user's documents, each with
// its status, active version, history, "new version" and delete.

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from "react";
import { api, apiUpload, ApiError, type DocumentItem, type DocumentVersion } from "@/lib/api";
import { ConfirmDialog, type ToastMessage } from "./ui";
import { FileIcon, HistoryIcon, RefreshIcon, Spinner, TrashIcon, UploadIcon } from "./icons";

const MAX_FILE_MB = 25; // keep in sync with the backend limit
const ACCEPT = ".pdf,.txt,.md";

type Notify = (type: ToastMessage["type"], text: string) => void;

function tooLarge(file: File, notify: Notify): boolean {
  // Check the size here first: no point sending a huge file just to be told "no".
  if (file.size <= MAX_FILE_MB * 1024 * 1024) return false;
  notify("error", `"${file.name}" is too large. The limit is ${MAX_FILE_MB} MB.`);
  return true;
}

export function Documents({
  notify,
  onDeleted,
  onReadyCount,
}: {
  notify: Notify;
  /** Called after a delete, so the chat can reload (quoting answers are removed). */
  onDeleted: () => void;
  /** Tells the page how many documents can answer questions (for the chat's empty state). */
  onReadyCount: (n: number) => void;
}) {
  const [docs, setDocs] = useState<DocumentItem[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const fetchDocs = useCallback(
    () =>
      api<{ documents: DocumentItem[] }>("/documents")
        .then((data) => {
          setDocs(data.documents);
          onReadyCount(data.documents.filter((d) => d.activeVersionNumber !== null).length);
        })
        .catch((err) => notify("error", err instanceof ApiError ? err.message : "Could not load documents.")),
    [notify, onReadyCount],
  );
  const load = useCallback(async () => {
    await fetchDocs();
  }, [fetchDocs]);

  // First load. State is only set when the response arrives.
  useEffect(() => {
    fetchDocs();
  }, [fetchDocs]);

  // While any document is processing, ask again every 2 seconds.
  const anyProcessing = docs?.some((d) => d.versions.some((v) => v.status === "processing")) ?? false;
  useEffect(() => {
    if (!anyProcessing) return;
    const timer = setTimeout(load, 2000);
    return () => clearTimeout(timer);
  }, [anyProcessing, docs, load]);

  async function uploadFile(file: File) {
    if (tooLarge(file, notify)) return;
    setUploading(true);
    try {
      await apiUpload("/documents", file);
      notify("info", `"${file.name}" uploaded. Reading it now…`);
      await load();
    } catch (err) {
      notify("error", err instanceof ApiError ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  function onFileChosen(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow choosing the same file again later
    if (file) uploadFile(file);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const files = e.dataTransfer.files;
    if (files.length > 1) notify("info", "One file at a time: uploading the first one.");
    if (files[0]) uploadFile(files[0]);
  }

  return (
    <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        disabled={uploading}
        className={`group flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-5 text-center transition ${
          dragging
            ? "border-indigo-400 bg-indigo-50"
            : "border-zinc-200 bg-zinc-50/60 hover:border-indigo-300 hover:bg-indigo-50/40"
        } disabled:cursor-wait`}
      >
        <span className="flex size-10 items-center justify-center rounded-full bg-white text-indigo-600 shadow-sm ring-1 ring-zinc-200 transition group-hover:scale-105">
          {uploading ? <Spinner /> : <UploadIcon size={18} />}
        </span>
        <span className="text-sm font-medium text-zinc-800">
          {uploading ? "Uploading…" : dragging ? "Drop to upload" : "Upload a document"}
        </span>
        <span className="text-xs text-zinc-500">Drag & drop or click · PDF, TXT, MD · up to {MAX_FILE_MB} MB</span>
      </button>
      <input ref={inputRef} type="file" accept={ACCEPT} onChange={onFileChosen} className="hidden" />

      <div>
        <div className="mb-2 flex items-center justify-between px-1">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Your documents</h2>
          {docs && docs.length > 0 && (
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600">{docs.length}</span>
          )}
        </div>

        {docs === null ? (
          <div className="space-y-2">
            {[0, 1].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-xl bg-zinc-100" />
            ))}
          </div>
        ) : docs.length === 0 ? (
          <p className="rounded-xl border border-zinc-100 bg-zinc-50 px-4 py-6 text-center text-sm text-zinc-500">
            No documents yet. Your uploads will appear here.
          </p>
        ) : (
          <ul className="space-y-2">
            {docs.map((d) => (
              <DocumentCard key={d.id} doc={d} notify={notify} reload={load} onDeleted={onDeleted} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function DocumentCard({
  doc,
  notify,
  reload,
  onDeleted,
}: {
  doc: DocumentItem;
  notify: Notify;
  reload: () => Promise<void>;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const latest = doc.versions[0];
  const active = doc.versions.find((v) => v.versionNumber === doc.activeVersionNumber);
  const processing = latest?.status === "processing";
  const ext = (active ?? latest)?.filename.split(".").pop()?.toLowerCase() ?? "";

  async function onNewVersion(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || tooLarge(file, notify)) return;
    setBusy(true);
    try {
      const r = await apiUpload<{ document: { versionNumber: number } }>(`/documents/${doc.id}/versions`, file);
      notify("info", `Version ${r.document.versionNumber} of "${doc.title}" uploaded. Reading it now…`);
      await reload();
    } catch (err) {
      notify("error", err instanceof ApiError ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    setBusy(true);
    try {
      const r = await api<{ answersRemoved: number }>(`/documents/${doc.id}`, { method: "DELETE" });
      const extra = r.answersRemoved ? ` ${r.answersRemoved} chat answer(s) that quoted it were removed.` : "";
      notify("success", `"${doc.title}" was deleted.${extra}`);
      setConfirming(false);
      await reload();
      onDeleted();
    } catch (err) {
      notify("error", err instanceof ApiError ? err.message : "Could not delete.");
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl border border-zinc-200 bg-white p-3 shadow-xs transition hover:border-zinc-300 hover:shadow-sm">
      <div className="flex items-start gap-3">
        <FileBadge ext={ext} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            {/* Text from users is shown as plain text: React escapes it, so no XSS. */}
            <p className="truncate text-sm font-medium text-zinc-900" title={doc.title}>
              {doc.title}
            </p>
            <StatusPill status={active ? (processing ? "updating" : "ready") : (latest?.status ?? "failed")} />
          </div>
          {active ? (
            <p className="mt-0.5 truncate text-xs text-zinc-500" title={active.filename}>
              v{active.versionNumber}
              {active.pageCount ? ` · ${active.pageCount} page${active.pageCount > 1 ? "s" : ""}` : ""} ·{" "}
              {formatSize(active.sizeBytes)}
            </p>
          ) : (
            latest && <p className="mt-0.5 truncate text-xs text-zinc-500">{latest.filename}</p>
          )}
        </div>
      </div>

      {latest && latest !== active && <LatestNote latest={latest} activeNumber={active?.versionNumber} />}

      <div className="mt-2.5 flex items-center gap-1 border-t border-zinc-100 pt-2">
        <ActionButton
          onClick={() => inputRef.current?.click()}
          disabled={busy || processing}
          label="New version"
          icon={<RefreshIcon size={14} />}
        />
        <input ref={inputRef} type="file" accept={ACCEPT} onChange={onNewVersion} className="hidden" />
        {doc.versions.length > 1 && (
          <ActionButton
            onClick={() => setShowHistory((s) => !s)}
            label={`History (${doc.versions.length})`}
            icon={<HistoryIcon size={14} />}
            pressed={showHistory}
          />
        )}
        <span className="flex-1" />
        <button
          onClick={() => setConfirming(true)}
          disabled={busy}
          title="Delete"
          aria-label={`Delete ${doc.title}`}
          className="rounded-md p-1.5 text-zinc-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
        >
          <TrashIcon size={15} />
        </button>
      </div>

      {showHistory && (
        <ol className="mt-2 space-y-1.5 border-l-2 border-zinc-100 pl-3">
          {doc.versions.map((v) => {
            const isActive = v.versionNumber === doc.activeVersionNumber;
            return (
              <li key={v.versionNumber} className="text-xs">
                <span className={`font-medium ${isActive ? "text-indigo-600" : "text-zinc-700"}`}>v{v.versionNumber}</span>
                <span className="text-zinc-500"> · {v.filename}</span>
                <span className="block text-zinc-400">
                  {new Date(v.createdAt).toLocaleString()} ·{" "}
                  {isActive ? (
                    <span className="font-medium text-emerald-600">active</span>
                  ) : v.status === "ready" ? (
                    "replaced"
                  ) : (
                    v.status
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <ConfirmDialog
        open={confirming}
        title={`Delete "${doc.title}"?`}
        confirmLabel="Delete permanently"
        danger
        busy={busy}
        onConfirm={onDelete}
        onClose={() => setConfirming(false)}
      >
        This removes {doc.versions.length > 1 ? `all ${doc.versions.length} versions` : "the document"}, its search
        data, and any chat answers that quoted it. This cannot be undone.
      </ConfirmDialog>
    </li>
  );
}

function ActionButton({
  onClick,
  disabled,
  label,
  icon,
  pressed,
}: {
  onClick: () => void;
  disabled?: boolean;
  label: string;
  icon: ReactNode;
  pressed?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition disabled:opacity-40 ${
        pressed ? "bg-indigo-50 text-indigo-700" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

/** Coloured file-type tile: red for PDF, blue for text. */
function FileBadge({ ext }: { ext: string }) {
  const pdf = ext === "pdf";
  return (
    <span
      className={`relative flex size-9 shrink-0 items-center justify-center rounded-lg ${
        pdf ? "bg-rose-50 text-rose-600" : "bg-sky-50 text-sky-600"
      }`}
    >
      <FileIcon size={18} />
      <span
        className={`absolute -bottom-1 rounded px-1 text-[8px] font-bold uppercase leading-3 text-white ${
          pdf ? "bg-rose-500" : "bg-sky-500"
        }`}
      >
        {ext || "doc"}
      </span>
    </span>
  );
}

/** Explains a newer version that is not (yet) the active one. */
function LatestNote({ latest, activeNumber }: { latest: DocumentVersion; activeNumber?: number }) {
  const still = activeNumber ? ` Version ${activeNumber} still answers questions.` : "";
  if (latest.status === "processing") {
    return (
      <div className="mt-2.5 space-y-1.5">
        <div className="h-1 overflow-hidden rounded-full bg-indigo-100">
          <div className="progress-stripe h-full w-full" />
        </div>
        <p className="text-xs text-zinc-500">
          Reading{activeNumber ? ` version ${latest.versionNumber}` : ""}…{still}
        </p>
      </div>
    );
  }
  if (latest.status === "failed") {
    return (
      <p className="mt-2.5 rounded-lg bg-red-50 px-2.5 py-2 text-xs leading-5 text-red-700">
        {activeNumber ? `Version ${latest.versionNumber} failed: ` : ""}
        {latest.error}
        {still}
      </p>
    );
  }
  return null;
}

function StatusPill({ status }: { status: "processing" | "ready" | "failed" | "updating" }) {
  const styles = {
    processing: "bg-amber-50 text-amber-700 ring-amber-200",
    updating: "bg-amber-50 text-amber-700 ring-amber-200",
    ready: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    failed: "bg-red-50 text-red-700 ring-red-200",
  };
  const labels = { processing: "Reading", updating: "Updating", ready: "Ready", failed: "Failed" };
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${styles[status]}`}
    >
      {(status === "processing" || status === "updating") && (
        <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
      )}
      {labels[status]}
    </span>
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
