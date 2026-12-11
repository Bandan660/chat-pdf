-- 003: documents, their versions, and the text of each page.

-- What the user sees in their list: "Employee Handbook".
CREATE TABLE documents (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title             text NOT NULL,
  -- The ONE version that search is allowed to read. Set when a version is ready.
  active_version_id uuid,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX documents_user_id_idx ON documents(user_id);

-- Each uploaded file is one version of a document.
CREATE TABLE document_versions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id    uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  -- Repeated here on purpose: every query can filter by owner directly (privacy).
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version_number int  NOT NULL,
  filename       text NOT NULL,
  mime_type      text NOT NULL,
  size_bytes     int  NOT NULL,
  -- Fingerprint of the file content: lets us spot the same file uploaded twice.
  sha256         text NOT NULL,
  status         text NOT NULL DEFAULT 'processing'
                 CHECK (status IN ('processing', 'ready', 'failed')),
  error          text,      -- a user-friendly reason when status = 'failed'
  page_count     int,
  created_at     timestamptz NOT NULL DEFAULT now(),
  ready_at       timestamptz,
  UNIQUE (document_id, version_number)
);
CREATE INDEX document_versions_user_id_idx ON document_versions(user_id);

-- Now that versions exist, point documents.active_version_id at them.
-- ON DELETE SET NULL: if that version is deleted, the document simply has no active version.
ALTER TABLE documents
  ADD CONSTRAINT documents_active_version_fk
  FOREIGN KEY (active_version_id) REFERENCES document_versions(id) ON DELETE SET NULL;

-- The extracted text, one row per page. The page number is what citations will show.
CREATE TABLE pages (
  version_id  uuid NOT NULL REFERENCES document_versions(id) ON DELETE CASCADE,
  page_number int  NOT NULL,
  text        text NOT NULL,
  PRIMARY KEY (version_id, page_number)
);
