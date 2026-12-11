-- Keyword search (Postgres full-text search), the partner of meaning search.
-- tsv holds each chunk's words in a normalized form ("days" → "day",
-- "resigning" → "resign"), with common words like "the" removed. Postgres keeps
-- it up to date by itself (GENERATED ... STORED), and the GIN index lets it find
-- every chunk containing a word without reading them all, like a book's index.
-- The heading is included, so a table under "Leave entitlements" matches "leave".
ALTER TABLE chunks ADD COLUMN tsv tsvector
  GENERATED ALWAYS AS (to_tsvector('english', coalesce(heading, '') || ' ' || content)) STORED;

CREATE INDEX chunks_tsv_idx ON chunks USING gin (tsv);
