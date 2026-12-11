-- 004: chunks, the small pieces of text that search will find and the AI will read.
-- (The embedding column is added in the next migration.)

CREATE TABLE chunks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id   uuid NOT NULL REFERENCES document_versions(id) ON DELETE CASCADE,
  -- Repeated for privacy filters: search can always add "WHERE user_id = me".
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Page this chunk comes from. Chunks never cross pages, so citations are exact.
  page_number  int  NOT NULL,
  -- Order of the chunk inside its version (0, 1, 2, ...).
  chunk_index  int  NOT NULL,
  -- The nearest heading above this chunk, e.g. "Leave entitlements". Gives
  -- table chunks full of numbers a topic that search can match.
  heading      text,
  kind         text NOT NULL CHECK (kind IN ('text', 'table')),
  content      text NOT NULL,
  UNIQUE (version_id, chunk_index)
);
CREATE INDEX chunks_user_id_idx ON chunks(user_id);
CREATE INDEX chunks_version_id_idx ON chunks(version_id);
