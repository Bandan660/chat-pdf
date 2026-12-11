"use client";
// Shared UI pieces: confirm dialog and toast notifications.

import { useEffect, useRef, type ReactNode } from "react";
import { AlertIcon, CheckIcon, XIcon } from "./icons";

/**
 * Accessible confirm dialog built on the native <dialog> element:
 * focus is trapped inside, Esc closes it, and the page behind is inert.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && !busy && onClose()} // click on backdrop
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-zinc-200 bg-white p-0 shadow-2xl"
    >
      <div className="p-6">
        <div className="flex gap-4">
          <span
            className={`flex size-10 shrink-0 items-center justify-center rounded-full ${
              danger ? "bg-red-50 text-red-600" : "bg-indigo-50 text-indigo-600"
            }`}
          >
            <AlertIcon size={20} />
          </span>
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-zinc-900">{title}</h2>
            <div className="text-sm leading-6 text-zinc-600">{children}</div>
          </div>
        </div>
      </div>
      <div className="flex justify-end gap-2 rounded-b-2xl border-t border-zinc-100 bg-zinc-50 px-6 py-3">
        <button
          onClick={onClose}
          disabled={busy}
          className="rounded-lg px-3.5 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-200/60 disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          onClick={onConfirm}
          disabled={busy}
          className={`rounded-lg px-3.5 py-2 text-sm font-medium text-white shadow-sm disabled:opacity-60 ${
            danger ? "bg-red-600 hover:bg-red-700" : "bg-indigo-600 hover:bg-indigo-700"
          }`}
        >
          {busy ? "Working…" : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}

export type ToastMessage = { id: number; type: "success" | "error" | "info"; text: string };

/** Stack of toasts in the bottom-right corner; each disappears after a few seconds. */
export function Toasts({ toasts, onDismiss }: { toasts: ToastMessage[]; onDismiss: (id: number) => void }) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4 sm:items-end"
    >
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function Toast({ toast, onDismiss }: { toast: ToastMessage; onDismiss: (id: number) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), toast.type === "error" ? 8000 : 5000);
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  const style = {
    success: "text-emerald-600 bg-emerald-50",
    error: "text-red-600 bg-red-50",
    info: "text-indigo-600 bg-indigo-50",
  }[toast.type];

  return (
    <div
      role={toast.type === "error" ? "alert" : "status"}
      className="pointer-events-auto flex w-full max-w-sm animate-slide-up items-start gap-3 rounded-xl border border-zinc-200 bg-white p-3 shadow-lg"
    >
      <span className={`flex size-7 shrink-0 items-center justify-center rounded-full ${style}`}>
        {toast.type === "success" ? <CheckIcon size={15} /> : <AlertIcon size={15} />}
      </span>
      <p className="flex-1 pt-1 text-sm text-zinc-700">{toast.text}</p>
      <button
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss"
        className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600"
      >
        <XIcon size={14} />
      </button>
    </div>
  );
}
