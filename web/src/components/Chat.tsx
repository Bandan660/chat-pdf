"use client";
// The chat: ask questions, get answers with clickable citations [1], [2] that show
// the exact excerpt, document, version and page the answer came from.

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { api, ApiError, type ChatMessage, type ChatSource } from "@/lib/api";
import { ConfirmDialog, type ToastMessage } from "./ui";
import {
  FileIcon,
  LayersIcon,
  MenuIcon,
  QuoteIcon,
  SearchOffIcon,
  SendIcon,
  ShieldIcon,
  SparklesIcon,
  TrashIcon,
} from "./icons";

/** Must match REMOVED_ANSWER in the server's documents/routes.ts. */
const REMOVED_ANSWER = "This answer was removed because a document it quoted was deleted.";
const MAX_QUESTION = 1000;

const SUGGESTIONS = [
  "What are the main topics covered?",
  "List the key numbers, limits or amounts mentioned.",
  "Are there any deadlines or dates I should know?",
];

export function Chat({
  readyCount,
  onOpenDocuments,
  notify,
}: {
  /** How many documents can answer (null while loading). */
  readyCount: number | null;
  onOpenDocuments: () => void;
  notify: (type: ToastMessage["type"], text: string) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    api<{ messages: ChatMessage[] }>("/chat")
      .then((d) => setMessages(d.messages))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load the chat."));
  }, []);

  // Keep the newest message in view.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending]);

  // The text box grows with its content, up to a limit.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [question]);

  async function ask(text?: string) {
    const q = (text ?? question).trim();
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
      inputRef.current?.focus();
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    ask();
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter makes a new line.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      ask();
    }
  }

  async function clear() {
    try {
      await api("/chat", { method: "DELETE" });
      setMessages([]);
      notify("success", "Conversation cleared.");
    } catch (err) {
      notify("error", err instanceof ApiError ? err.message : "Could not clear the chat.");
    } finally {
      setConfirmClear(false);
    }
  }

  const empty = messages !== null && messages.length === 0 && !pending;
  const noDocuments = readyCount === 0;

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-zinc-200 bg-white/80 px-4 backdrop-blur sm:px-6">
        <button
          onClick={onOpenDocuments}
          aria-label="Open documents"
          className="rounded-lg p-2 text-zinc-600 hover:bg-zinc-100 lg:hidden"
        >
          <MenuIcon />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-[15px] font-semibold text-zinc-900">Ask your documents</h1>
          <p className="truncate text-xs text-zinc-500">
            Answers come only from your files, with the page they came from.
          </p>
        </div>
        {messages && messages.length > 0 && (
          <button
            onClick={() => setConfirmClear(true)}
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <TrashIcon size={15} />
            <span className="hidden sm:inline">Clear chat</span>
          </button>
        )}
      </header>

      <div className="scroll-thin flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
          {messages === null && !error && (
            <div className="space-y-6">
              <div className="ml-auto h-10 w-48 animate-pulse rounded-2xl bg-zinc-200/70" />
              <div className="h-24 w-3/4 animate-pulse rounded-2xl bg-zinc-200/70" />
            </div>
          )}

          {empty && (
            <EmptyState noDocuments={noDocuments} onOpenDocuments={onOpenDocuments} onSuggestion={(s) => ask(s)} />
          )}

          <div className="space-y-8">
            {messages?.map((m) =>
              m.role === "user" ? <UserMessage key={m.id} text={m.content} /> : <AssistantMessage key={m.id} message={m} />,
            )}
            {pending && (
              <>
                <UserMessage text={pending} />
                <Thinking />
              </>
            )}
          </div>
          <div ref={bottomRef} className="h-2" />
        </div>
      </div>

      <div className="shrink-0 bg-linear-to-t from-zinc-50 via-zinc-50 to-transparent px-4 pb-4 pt-2 sm:px-6">
        <div className="mx-auto w-full max-w-3xl">
          {error && (
            <p role="alert" className="mb-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {error}
            </p>
          )}
          <form
            onSubmit={onSubmit}
            className="flex items-end gap-2 rounded-2xl border border-zinc-200 bg-white p-2 pl-4 shadow-sm transition focus-within:border-indigo-300 focus-within:ring-4 focus-within:ring-indigo-100"
          >
            <textarea
              ref={inputRef}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              maxLength={MAX_QUESTION}
              placeholder={noDocuments ? "Upload a document first, then ask about it…" : "Ask a question about your documents…"}
              aria-label="Your question"
              className="max-h-[200px] flex-1 resize-none bg-transparent py-2 text-[15px] leading-6 text-zinc-900 outline-none placeholder:text-zinc-400"
            />
            <button
              type="submit"
              disabled={!question.trim() || !!pending}
              aria-label="Send question"
              className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm transition hover:bg-indigo-700 disabled:bg-zinc-200 disabled:text-zinc-400 disabled:shadow-none"
            >
              <SendIcon size={18} />
            </button>
          </form>
          <p className="mt-2 flex justify-between px-1 text-[11px] text-zinc-400">
            <span>Enter to send · Shift + Enter for a new line</span>
            {question.length > MAX_QUESTION * 0.8 && (
              <span>
                {question.length}/{MAX_QUESTION}
              </span>
            )}
          </p>
        </div>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Clear the conversation?"
        confirmLabel="Clear chat"
        danger
        onConfirm={clear}
        onClose={() => setConfirmClear(false)}
      >
        All questions and answers will be removed. Your documents are not affected.
      </ConfirmDialog>
    </div>
  );
}

function EmptyState({
  noDocuments,
  onOpenDocuments,
  onSuggestion,
}: {
  noDocuments: boolean;
  onOpenDocuments: () => void;
  onSuggestion: (s: string) => void;
}) {
  return (
    <div className="flex animate-fade-in flex-col items-center pt-6 text-center sm:pt-12">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-linear-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/25">
        <SparklesIcon size={26} />
      </span>
      <h2 className="mt-5 text-2xl font-semibold tracking-tight text-zinc-900">
        {noDocuments ? "Start by uploading a document" : "What would you like to know?"}
      </h2>
      <p className="mt-2 max-w-md text-sm leading-6 text-zinc-500">
        {noDocuments
          ? "Add a PDF, TXT or Markdown file. Once it's ready, ask anything about it and get answers that point to the exact page."
          : "Ask in your own words. Every answer cites the document and page it came from, and says so when the answer isn't there."}
      </p>

      {noDocuments ? (
        <button
          onClick={onOpenDocuments}
          className="mt-6 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 lg:hidden"
        >
          Upload a document
        </button>
      ) : (
        <div className="mt-7 grid w-full max-w-xl gap-2 sm:grid-cols-3">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              onClick={() => onSuggestion(s)}
              className="rounded-xl border border-zinc-200 bg-white px-3.5 py-3 text-left text-sm leading-5 text-zinc-700 shadow-xs transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="mt-10 grid w-full max-w-xl gap-3 text-left sm:grid-cols-3">
        <Feature icon={<QuoteIcon size={16} />} title="Cited answers" text="Every fact links to its page." />
        <Feature icon={<ShieldIcon size={16} />} title="Private" text="Only you can search your files." />
        <Feature icon={<LayersIcon size={16} />} title="Latest version" text="Old versions never answer." />
      </div>
    </div>
  );
}

function Feature({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="flex gap-2.5">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
        {icon}
      </span>
      <div>
        <p className="text-sm font-medium text-zinc-800">{title}</p>
        <p className="text-xs text-zinc-500">{text}</p>
      </div>
    </div>
  );
}

function UserMessage({ text }: { text: string }) {
  return (
    <div className="flex animate-slide-up justify-end">
      <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-indigo-600 px-4 py-2.5 text-[15px] leading-6 text-white shadow-sm">
        {text}
      </p>
    </div>
  );
}

function AssistantAvatar() {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
      <SparklesIcon size={15} />
    </span>
  );
}

function Thinking() {
  return (
    <div className="flex animate-slide-up gap-3" role="status">
      <AssistantAvatar />
      <div className="flex items-center gap-3 rounded-2xl rounded-tl-md border border-zinc-200 bg-white px-4 py-3 shadow-xs">
        <span className="flex gap-1">
          <span className="typing-dot size-1.5 rounded-full bg-indigo-500" />
          <span className="typing-dot size-1.5 rounded-full bg-indigo-500" />
          <span className="typing-dot size-1.5 rounded-full bg-indigo-500" />
        </span>
        <span className="text-sm text-zinc-500">Searching your documents…</span>
      </div>
    </div>
  );
}

function AssistantMessage({ message }: { message: ChatMessage }) {
  const [open, setOpen] = useState<number | null>(null);
  const openSource = message.sources.find((s) => s.number === open);
  const toggle = (n: number) => setOpen((o) => (o === n ? null : n));

  if (message.content === REMOVED_ANSWER) {
    return (
      <div className="flex animate-slide-up gap-3">
        <AssistantAvatar />
        <p className="flex items-center gap-2 rounded-2xl rounded-tl-md border border-dashed border-zinc-300 px-4 py-3 text-sm italic text-zinc-500">
          <TrashIcon size={15} /> {message.content}
        </p>
      </div>
    );
  }

  if (message.answered === false) {
    return (
      <div className="flex animate-slide-up gap-3">
        <AssistantAvatar />
        <div className="max-w-[85%] rounded-2xl rounded-tl-md border border-amber-200 bg-amber-50/60 px-4 py-3">
          <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-amber-800">
            <SearchOffIcon size={14} /> Not found in your documents
          </p>
          <p className="text-[15px] leading-6 text-zinc-700">{message.content}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex animate-slide-up gap-3">
      <AssistantAvatar />
      <div className="min-w-0 flex-1 space-y-3">
        <div className="rounded-2xl rounded-tl-md border border-zinc-200 bg-white px-4 py-3 text-[15px] leading-7 text-zinc-800 shadow-xs">
          <FormattedAnswer text={message.content} open={open} onCite={toggle} />
        </div>

        {message.sources.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Sources</p>
            <div className="flex flex-wrap gap-1.5">
              {message.sources.map((s) => (
                <button
                  key={s.number}
                  onClick={() => toggle(s.number)}
                  aria-expanded={open === s.number}
                  className={`flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                    open === s.number
                      ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                      : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:bg-zinc-50"
                  }`}
                >
                  <span className="flex size-4 items-center justify-center rounded bg-indigo-100 text-[10px] font-semibold text-indigo-700">
                    {s.number}
                  </span>
                  <FileIcon size={13} className="shrink-0 text-zinc-400" />
                  <span className="truncate">{s.documentTitle}</span>
                  <span className="shrink-0 text-zinc-400">
                    v{s.versionNumber} · p.{s.pageNumber}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {openSource && <SourceCard source={openSource} />}
      </div>
    </div>
  );
}

/**
 * Renders the answer as plain React text (never as HTML, so a document cannot
 * inject markup): paragraphs, "- " bullet lists, **bold**, and [n] citations as
 * clickable chips.
 */
function FormattedAnswer({ text, open, onCite }: { text: string; open: number | null; onCite: (n: number) => void }) {
  const blocks: { type: "p" | "ul"; lines: string[] }[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    if (bullet) {
      const last = blocks[blocks.length - 1];
      if (last?.type === "ul") last.lines.push(bullet[1]);
      else blocks.push({ type: "ul", lines: [bullet[1]] });
    } else {
      blocks.push({ type: "p", lines: [line] });
    }
  }

  const inline = (s: string) =>
    s.split(/(\[\d+\]|\*\*[^*]+\*\*)/g).map((part, i) => {
      const cite = part.match(/^\[(\d+)\]$/);
      if (cite) {
        const n = Number(cite[1]);
        return (
          <button
            key={i}
            onClick={() => onCite(n)}
            aria-label={`Show source ${n}`}
            className={`mx-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-md px-1 align-[2px] text-[10px] font-semibold transition ${
              open === n ? "bg-indigo-600 text-white" : "bg-indigo-100 text-indigo-700 hover:bg-indigo-200"
            }`}
          >
            {n}
          </button>
        );
      }
      const bold = part.match(/^\*\*([^*]+)\*\*$/);
      if (bold) return <strong key={i} className="font-semibold text-zinc-900">{bold[1]}</strong>;
      return <span key={i}>{part}</span>;
    });

  return (
    <div className="space-y-2">
      {blocks.map((b, i) =>
        b.type === "p" ? (
          <p key={i}>{inline(b.lines[0])}</p>
        ) : (
          <ul key={i} className="list-disc space-y-1 pl-5 marker:text-zinc-400">
            {b.lines.map((l, j) => (
              <li key={j}>{inline(l)}</li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

function SourceCard({ source }: { source: ChatSource }) {
  // Table chunks ("| a | b |" rows) read better in a monospaced font.
  const isTable = source.excerpt.split("\n").filter((l) => l.trim().startsWith("|")).length >= 2;
  // Headings are stored as "## Heading" (Markdown); show them without the marker.
  const text = source.excerpt.replace(/^#{1,6}\s+/gm, "");
  return (
    <div className="animate-fade-in overflow-hidden rounded-xl border border-indigo-100 bg-white shadow-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-indigo-50 bg-indigo-50/60 px-4 py-2 text-xs">
        <span className="flex size-4 items-center justify-center rounded bg-indigo-600 text-[10px] font-semibold text-white">
          {source.number}
        </span>
        <span className="font-medium text-zinc-800">{source.documentTitle}</span>
        <span className="text-zinc-500">
          version {source.versionNumber} · page {source.pageNumber}
          {source.heading ? ` · ${source.heading}` : ""}
        </span>
      </div>
      <pre
        className={`scroll-thin max-h-64 overflow-auto whitespace-pre-wrap border-l-4 border-indigo-200 px-4 py-3 text-zinc-700 ${
          isTable ? "font-mono text-xs leading-5" : "font-sans text-sm leading-6"
        }`}
      >
        {text}
      </pre>
    </div>
  );
}
