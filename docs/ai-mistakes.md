# Where the AI was wrong

A running log, written as it happens. Each entry: what the AI suggested, how it was caught, and the fix.

## 1. The proxy silently broke the login rate limit

- **What the AI did:** it added a per-IP rate limit to login and signup (Step 2b). In the next step it routed all `/api` traffic through a Next.js rewrite, so login cookies would work across domains after deployment.
- **Why that was wrong:** behind the rewrite, every request reaches Express from the Next.js server. Express saw the same IP (`::1`) for every user, and no `X-Forwarded-For` header was passed on. The "per-IP" limit became one limit shared by the whole world: one attacker could lock everyone out, and an attacker still got a full allowance per account.
- **How it was caught:** while reviewing Step 2c we asked "what IP does Express see now?", added a temporary `/api/debug-ip` endpoint, and compared a direct request with a proxied one: `::ffff:127.0.0.1` vs `::1`, and `x-forwarded-for: null`.
- **Fix:** login and signup are now limited per email address (10 attempts per 15 minutes), which protects each account no matter where the attacker connects from. Tested: an email is blocked on its 11th attempt (HTTP 429), while a different email still works.
- **Lesson:** a change at one layer (routing) can quietly break an assumption at another (security). Re-test security features after any infrastructure change.

## 2. "The 10 MB proxy limit doesn't apply to us" (it did)

- **What the AI said:** while setting up the Next.js rewrite proxy (Step 2c), it read the docs for `proxyClientMaxBodySize` (default 10 MB) and concluded the limit only applies to Next's `proxy.ts` feature, not to rewrites. So, it said, uploads up to the backend's 25 MB limit would pass.
- **Why that was wrong:** rewrites are cut off at 10 MB too. Any upload over 10 MB failed with a bare `500 Internal Server Error`, and the backend logged only `Request aborted`.
- **How it was caught:** the Step 3 upload tests included an over-limit (26 MB) file, which should have returned our clear 413 message but returned a 500. Bisecting with 5, 9, 11 and 20 MB files through the proxy (202, 202, 500, 500), against 26 MB sent straight to the backend (a correct 413), pinned the cut at 10 MB in the proxy.
- **Fix:** set `experimental.proxyClientMaxBodySize: "30mb"` (above the backend's 25 MB limit, so the backend's clear message gets through), and check the file size in the browser before uploading. Re-tested: 11 MB and 20 MB upload fine; 26 MB returns "File is too large. The limit is 25 MB."
- **Lesson:** "the docs suggest it won't happen" is a guess. Test the boundary: one file just under the limit and one just over.

## 3. Outdated model names (caught before any code used them)

- **What the AI planned:** to answer questions with `gemini-2.5-flash`, the model it knew as Gemini's standard free-tier choice.
- **Why that was wrong:** by the time of this project that model was closed to new API keys: it returns `404 "no longer available to new users"`. The AI's knowledge of which models exist (and which are free) was out of date.
- **How it was caught:** before writing the answer code, we listed the models the key can see and sent one tiny real request to each candidate. Both 2.5 models returned 404; `gemini-3.5-flash` and `gemini-3.5-flash-lite` worked.
- **Fix:** model names now live in config (`GEMINI_CHAT_MODEL`, `GEMINI_CHAT_FALLBACK_MODEL` in `.env`) with tested defaults, and a second model takes over automatically if the first is busy or down.
- **Lesson:** an AI's knowledge of fast-moving external APIs (model names, prices, free limits) is a guess. Probe the real API first, and keep such names out of the code.
