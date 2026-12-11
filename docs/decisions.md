# Decisions and trade-offs (running log, feeds the README)

## Storage and privacy
- **Original files are never stored.** Uploads are read in memory, their text is saved per page in Postgres, and the file is discarded. One place holds all user data, so delete is a single cascading database delete and there's no file bucket to secure. Cost: we can't show the original PDF or re-parse it with a better parser later (the user would re-upload).
- **One database (Postgres + pgvector) for users, documents, text and vectors.** Privacy filters, version switching and deletes each run in one transaction, with no second system to keep in sync.
- **Session cookies, not JWTs.** Sessions live in the database, so logout and account deletion take effect immediately. Only a SHA-256 hash of each token is stored.
- **Same-origin API proxy** (Next.js rewrites). The browser only talks to the frontend's domain, so first-party cookies keep working when frontend and backend are deployed on different domains.

## Ingestion
- **Background processing with status** (processing → ready / failed, with a user-friendly reason). Uploads answer at once (202); the page polls every 2 seconds. Processing interrupted by a restart is marked failed on startup: we don't keep files, so it can't resume.
- **New text is saved and its version activated in one transaction**, so search never sees a half-processed version or a mix of versions.
- **File type is checked by content** (`%PDF-` bytes, valid UTF-8), not by extension. Duplicates are detected by SHA-256.
- **Limits:** 25 MB per file, 500 pages per PDF, PDF/TXT/MD only.

## PDF parsing
- **pdf.js, with our own layout rebuilding:** pieces with the same y form a line; a horizontal gap of more than ~1.5 font sizes starts a new table column; rows with 2+ columns become `| a | b |`; a vertical gap of more than ~1.8 lines starts a new paragraph, except between table rows.
- **Known limitation: table cells that wrap onto several lines** are not rebuilt as one cell (the row label can land between the wrapped lines). The text is kept, just not in table form. Seen on a real Google Docs export. Upgrade path: send pages that contain tables to a vision model (e.g. Gemini) to convert them to markdown.
- **Not built: OCR for scanned PDFs.** These are detected (fewer than ~20 characters per page on average) and rejected with a clear message rather than answering from nothing.
- **Not built: two-column page layouts** (e.g. academic papers) may interleave the columns line by line.
- Password-protected and damaged PDFs get clear error messages.

## Security
- **Login rate limit per email** (10 attempts per 15 minutes), not per IP: behind the proxy all requests share one IP (see `ai-mistakes.md`). Trade-off: someone can lock a known email out for 15 minutes.
- **Signup reveals whether an email is registered** ("already exists"). Accepted for usability; slowed by the rate limit.

## Chunking
- **About 1,200 characters per chunk (~200 words), 200 characters of overlap** between prose chunks: big enough to keep context, small enough that one chunk is about one topic.
- **Structure-aware splitting:** cut at paragraphs first, then sentences, then words, then characters (for text without spaces, such as Chinese or Japanese).
- **Tables are split only between rows, and the header row is repeated in every part**, so numbers never lose their column names. No overlap after tables (the repeated header does that job).
- **Chunks never cross pages**, so the page number in a citation is always exact. Trade-off: a paragraph that runs across a page break is split into two chunks.
- **Each chunk keeps the heading it sits under**, carried across pages, so a table of numbers still has a topic for search.
- **Headings in PDFs are found by font size:** a single line at 1.2× or more of the document's most common text size becomes `## Heading`. Headings in the same font as the body (bold only) are missed. "Page N" footers are dropped.
- Unit tests: `npm test -w server` (10 tests covering the rules above).
