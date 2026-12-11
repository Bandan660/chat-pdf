-- 002: turn on pgvector, which adds the "vector" column type and similarity search.
-- Needed later to store embeddings (meaning-as-numbers) for each chunk.
CREATE EXTENSION IF NOT EXISTS vector;
