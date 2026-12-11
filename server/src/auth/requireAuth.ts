// Middleware = a function that runs BEFORE a route's handler.
// requireAuth checks the session cookie and either attaches the user to the
// request or stops it with 401 Unauthorized.
import type { NextFunction, Request, Response } from "express";
import { SESSION_COOKIE, findSessionUser, type SessionUser } from "./sessions.js";

// Tell TypeScript that requests can carry a logged-in user.
declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token: string | undefined = req.cookies?.[SESSION_COOKIE];
  const user = token ? await findSessionUser(token) : null;

  if (!user) {
    res.status(401).json({ error: "Please log in." });
    return;
  }

  // From here on, routes use req.user.id (decided by the SERVER),
  // never a user ID sent by the browser. This is the base of privacy.
  req.user = user;
  next();
}

/** For use inside routes protected by requireAuth. */
export function currentUser(req: Request): SessionUser {
  if (!req.user) throw new Error("currentUser() used on a route without requireAuth");
  return req.user;
}
