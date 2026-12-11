-- Each chunk gets its embedding: 768 numbers describing its meaning.
-- NOT NULL: a chunk without an embedding could never be found by meaning search,
-- so it is not allowed to exist.
ALTER TABLE chunks ADD COLUMN embedding vector(768) NOT NULL;

-- Which model made the embeddings of this version. Vectors from different models
-- live on different "maps" and must never be compared; if we change models, this
-- tells us which versions need re-embedding (npm run reindex).
ALTER TABLE document_versions ADD COLUMN embedding_model text;

-- No vector index (HNSW / IVFFlat) on purpose, for now: every search is filtered to
-- one user's chunks first (an indexed user_id lookup), and comparing a question
-- against a few thousand chunks exactly takes milliseconds. Approximate indexes
-- combined with that filter can silently miss results. See docs/decisions.md.
