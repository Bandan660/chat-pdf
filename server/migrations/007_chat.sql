-- 007: chat history. One running conversation per user (with a "clear" button).

CREATE TABLE messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('user', 'assistant')),
  content     text NOT NULL,
  -- For assistant messages: false when the app declined to answer (no evidence).
  answered    boolean,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_user_id_idx ON messages(user_id, created_at);

-- The sources an answer cited: what the user sees when clicking [1], [2]...
-- document_id is kept so that deleting a document can find (and remove) every
-- answer that quoted it: "delete means gone" includes chat history.
CREATE TABLE message_sources (
  message_id      uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  source_number   int  NOT NULL,
  document_id     uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  chunk_id        uuid REFERENCES chunks(id) ON DELETE SET NULL,
  document_title  text NOT NULL,
  version_number  int  NOT NULL,
  page_number     int  NOT NULL,
  heading         text,
  excerpt         text NOT NULL,
  PRIMARY KEY (message_id, source_number)
);
CREATE INDEX message_sources_document_id_idx ON message_sources(document_id);
