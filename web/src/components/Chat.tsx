"use client";
// The chat: ask questions, get answers with clickable citations [1], [2] that show
// the exact excerpt, document, version and page the answer came from.

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { api, ApiError, type ChatMessage, type ChatSource } from "@/lib/api";

export function Chat() {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ messages: ChatMessage[] }>("/chat")
      .then((d) => setMessages(d.messages))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load the chat."));
  }, []);

  // Keep the newest message in view.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending]);

  async function ask(e?: FormEvent) {
    e?.preventDefault();
    const q = question.trim();
    if (!q || pending) return;
    setPending(q);
    setQuestion("");
    setError(null);
    try {
      const d = await api<{ messages: ChatMessage[] }>("/chat", { method: "POST", body: { question: q } });
      setMessages((m) => [...(m ?? []), ...d.messages]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
      setQuestion(q); // give the question back so it can be sent again
    } finally {
      setPending(null);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter makes a new line.
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      ask();
    }
  }

  async function clear() {
    if (!confirm("Clear the whole conversation?")) return;
    try {
      await api("/chat", { method: "DELETE" });
      setMessages([]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not clear the chat.");
    }
  }

  return (
    <section className="flex h-[calc(100vh-8rem)] flex-col rounded-lg border border-zinc-200 bg-white">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
        <h2 className="font-semibold text-zinc-900">Ask your documents</h2>
        {messages && messages.length > 0 && (
          <button onClick={clear} className="text-sm text-zinc-500 hover:text-zinc-900">
            Clear chat
          </button>
        )}
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages === null && !error && <p className="text-zinc-500">Loading…</p>}
        {messages?.length === 0 && !pending && (
          <p className="mt-8 text-center text-sm text-zinc-500">
            Ask a question about your documents. Answers come only from your files, with the page they came from.
          </p>
        )}
        {messages?.map((m) => (m.role === "user" ? <UserBubble key={m.id} text={m.content} /> : <AnswerBubble key={m.id} message={m} />))}
        {pending && (
          <>
            <UserBubble text={pending} />
            <p className="text-sm text-zinc-500" role="status">
              Searching your documents…
            </p>
          </>
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <p role="alert" className="mx-4 mb-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <form onSubmit={ask} className="flex gap-2 border-t border-zinc-200 p-3">
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={onKeyDown}
          rows={2}
          maxLength={1000}
          placeholder="e.g. How many sick days do I get?"
          aria-label="Your question"
          className="flex-1 resize-none rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!question.trim() || !!pending}
          className="self-end rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
        >
          Ask
        </button>
      </form>
    </section>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] whitespace-pre-wrap rounded-lg bg-zinc-900 px-3 py-2 text-sm text-white">{text}</p>
    </div>
  );
}

function AnswerBubble({ message }: { message: ChatMessage }) {
  const [open, setOpen] = useState<number | null>(null);
  const openSource = message.sources.find((s) => s.number === open);

  if (message.answered === false) {
    return (
      <div className="max-w-[85%] rounded-lg border border-dashed border-zinc-300 px-3 py-2 text-sm text-zinc-600">
        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-zinc-400">Not found in your documents</p>
        {message.content}
      </div>
    );
  }

  // Split "Sick leave is 12 days [1]." into text and citation buttons.
  // Answer text is rendered as plain text (React escapes it), never as HTML.
  const parts = message.content.split(/(\[\d+\])/g);
  return (
    <div className="max-w-[85%] space-y-2">
      <p className="whitespace-pre-wrap rounded-lg bg-zinc-100 px-3 py-2 text-sm text-zinc-900">
        {parts.map((part, i) => {
          const n = part.match(/^\[(\d+)\]$/)?.[1];
          if (!n) return <span key={i}>{part}</span>;
          const num = Number(n);
          return (
            <button
              key={i}
              onClick={() => setOpen(open === num ? null : num)}
              aria-label={`Show source ${num}`}
              className={`mx-0.5 rounded px-1 align-super text-[10px] font-semibold ${
                open === num ? "bg-blue-600 text-white" : "bg-blue-100 text-blue-700 hover:bg-blue-200"
              }`}
            >
              {num}
            </button>
          );
        })}
      </p>

      <div className="flex flex-wrap gap-1.5">
        {message.sources.map((s) => (
          <button
            key={s.number}
            onClick={() => setOpen(open === s.number ? null : s.number)}
            className={`rounded-full border px-2 py-0.5 text-xs ${
              open === s.number ? "border-blue-600 bg-blue-50 text-blue-700" : "border-zinc-300 text-zinc-600 hover:bg-zinc-50"
            }`}
          >
            [{s.number}] {s.documentTitle} · v{s.versionNumber} · p.{s.pageNumber}
          </button>
        ))}
      </div>

      {openSource && <SourcePanel source={openSource} />}
    </div>
  );
}

function SourcePanel({ source }: { source: ChatSource }) {
  return (
    <div className="rounded-md border border-blue-200 bg-blue-50/50 p-3 text-xs">
      <p className="mb-2 font-medium text-zinc-700">
        {source.documentTitle} · version {source.versionNumber} · page {source.pageNumber}
        {source.heading ? ` · ${source.heading}` : ""}
      </p>
      <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap font-sans text-zinc-700">{source.excerpt}</pre>
    </div>
  );
}
