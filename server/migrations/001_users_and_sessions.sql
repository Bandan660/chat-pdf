-- 001: users and login sessions.

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Emails are saved in lowercase so "A@x.com" and "a@x.com" are the same account.
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  -- We never store the real password, only a one-way hash of it.
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  -- The browser holds a random secret token. We store only its SHA-256 hash,
  -- so even someone who reads this table cannot log in as the user.
  id          text PRIMARY KEY,
  -- Foreign key: every session belongs to one user.
  -- ON DELETE CASCADE: deleting the user deletes their sessions automatically.
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sessions_user_id_idx ON sessions(user_id);
