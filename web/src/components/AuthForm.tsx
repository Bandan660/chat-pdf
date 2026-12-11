"use client";
// One form used by both the Log in and Sign up pages.
// Split layout: brand panel on the left (large screens), form on the right.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError, type User } from "@/lib/api";
import { AlertIcon, BrandMark, EyeIcon, EyeOffIcon, LayersIcon, QuoteIcon, ShieldIcon, Spinner } from "./icons";

type Mode = "login" | "signup";

const TEXT = {
  login: {
    title: "Welcome back",
    subtitle: "Log in to ask questions about your documents.",
    button: "Log in",
    busy: "Logging in…",
    switchText: "No account yet?",
    switchLink: "Create one",
    switchHref: "/signup",
  },
  signup: {
    title: "Create your account",
    subtitle: "Upload documents and get answers you can check.",
    button: "Create account",
    busy: "Creating account…",
    switchText: "Already have an account?",
    switchLink: "Log in",
    switchHref: "/login",
  },
} as const;

export function AuthForm({ mode }: { mode: Mode }) {
  const t = TEXT[mode];
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault(); // stop the browser's default full-page form submit
    setError(null);
    setBusy(true);
    try {
      await api<{ user: User }>(`/auth/${mode}`, { method: "POST", body: { email, password } });
      // The backend set the session cookie; go to the app.
      router.replace("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  const inputClass =
    "w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-[15px] text-zinc-900 shadow-xs outline-none transition placeholder:text-zinc-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100";

  return (
    <div className="flex min-h-dvh">
      {/* Brand panel */}
      <aside className="relative hidden w-[46%] max-w-xl flex-col justify-between gap-10 overflow-hidden bg-zinc-950 p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -left-24 -top-24 size-96 rounded-full bg-indigo-600/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 right-0 size-96 rounded-full bg-violet-600/25 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <BrandMark size={36} />
          <span className="text-lg font-semibold tracking-tight">Chat with your docs</span>
        </div>

        <div className="relative space-y-8">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight">
            Ask your documents.
            <br />
            <span className="bg-linear-to-r from-indigo-300 to-violet-300 bg-clip-text text-transparent">
              Get answers you can check.
            </span>
          </h2>
          <ul className="space-y-5">
            <Point icon={<QuoteIcon size={18} />} title="Every answer is cited">
              Each fact links to the document and page it came from, and it says so when the answer isn&apos;t there.
            </Point>
            <Point icon={<ShieldIcon size={18} />} title="Private by design">
              Your files are searchable only by you. Delete one and it&apos;s gone, including from your chat.
            </Point>
            <Point icon={<LayersIcon size={18} />} title="Always the latest version">
              Upload a new version and only it answers. Old versions never mix in.
            </Point>
          </ul>
        </div>

        <p className="relative text-xs text-zinc-500">PDF, TXT and Markdown · up to 25 MB per file</p>
      </aside>

      {/* Form */}
      <main className="flex flex-1 items-center justify-center bg-zinc-50 p-6">
        <div className="w-full max-w-sm animate-slide-up">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <BrandMark size={32} />
            <span className="text-base font-semibold tracking-tight text-zinc-900">Chat with your docs</span>
          </div>

          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{t.title}</h1>
          <p className="mt-1.5 text-sm text-zinc-500">{t.subtitle}</p>

          <form onSubmit={onSubmit} className="mt-8 space-y-5">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-zinc-700">Email</span>
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-zinc-700">Password</span>
              <span className="relative block">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={mode === "signup" ? 8 : undefined}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputClass} pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-zinc-400 hover:text-zinc-700"
                >
                  {showPassword ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
                </button>
              </span>
            </label>

            {error && (
              <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                <AlertIcon size={16} className="mt-0.5 shrink-0" />
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-[15px] font-medium text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:opacity-70"
            >
              {busy && <Spinner />}
              {busy ? t.busy : t.button}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-zinc-500">
            {t.switchText}{" "}
            <Link href={t.switchHref} className="font-medium text-indigo-600 hover:text-indigo-700">
              {t.switchLink}
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

function Point({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-4">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-indigo-200 ring-1 ring-white/15">
        {icon}
      </span>
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-0.5 text-sm leading-6 text-zinc-400">{children}</p>
      </div>
    </li>
  );
}
