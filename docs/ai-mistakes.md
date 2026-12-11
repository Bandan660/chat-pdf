# Where the AI was wrong

A running log, written as it happens. Each entry: what the AI suggested, how it was caught, and the fix.

## 1. The proxy silently broke the login rate limit

- **What the AI did:** it added a per-IP rate limit to login and signup (Step 2b). In the next step it routed all `/api` traffic through a Next.js rewrite, so login cookies would work across domains after deployment.
- **Why that was wrong:** behind the rewrite, every request reaches Express from the Next.js server. Express saw the same IP (`::1`) for every user, and no `X-Forwarded-For` header was passed on. The "per-IP" limit became one limit shared by the whole world: one attacker could lock everyone out, and an attacker still got a full allowance per account.
- **How it was caught:** while reviewing Step 2c we asked "what IP does Express see now?", added a temporary `/api/debug-ip` endpoint, and compared a direct request with a proxied one: `::ffff:127.0.0.1` vs `::1`, and `x-forwarded-for: null`.
- **Fix:** login and signup are now limited per email address (10 attempts per 15 minutes), which protects each account no matter where the attacker connects from. Tested: an email is blocked on its 11th attempt (HTTP 429), while a different email still works.
- **Lesson:** a change at one layer (routing) can quietly break an assumption at another (security). Re-test security features after any infrastructure change.
