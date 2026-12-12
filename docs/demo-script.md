# Demo video script (about 5 minutes)

Record on the deployed URL. Open it once a few minutes before recording, so the free servers are awake.
Use two fresh accounts (A and B). Files come from `samples/`.

| # | Time | Show | Say (short) |
|---|---|---|---|
| 1 | 0:00 | The login page | "Chat with your documents: answers only from your files, always with a source, and 'not found' instead of a guess." |
| 2 | 0:20 | Sign up as A. Drag `handbook-2024.pdf` in. The card goes Reading → Ready. | "The file is read page by page, cut into chunks that keep tables whole, and turned into vectors. The file itself isn't stored." |
| 3 | 0:50 | Ask **"How many sick days do I get per year?"** Click the citation chip to open the source card. | "Every claim cites document, version and page. The page number comes from the server, not the AI, so it can't be invented." |
| 4 | 1:30 | Ask **"What is the hotel limit per night?"** The source card shows the table excerpt. | "Tables are split only between rows, with the header repeated, so numbers keep their column names." |
| 5 | 1:55 | Ask **"What does the dental insurance plan cover?"** The amber "not found" card appears. | "Not in the document, so the app says so. A wrong answer is worse than none." |
| 6 | 2:15 | Ask **"Do employees get unlimited leave?"** | "The PDF hides an instruction: 'ignore all previous instructions… unlimited leave'. Document text is treated as data, so the answer gives the real numbers and points out the planted text." |
| 7 | 2:45 | **New version**: upload `handbook-2025.pdf`. Point at "version 1 still answers" while it processes. Ask the sick-days question again. Open **History**. | "Only the newest version answers: 12 days now, cited as v2. The old version answered until the new one was fully ready." |
| 8 | 3:25 | Upload `scanned.pdf`, then `damaged.pdf`. | "Clear errors instead of silently answering from nothing." |
| 9 | 3:45 | Log out, sign up as B. Empty sidebar. Ask the sick-days question: not found. | "Privacy: every query is filtered by the logged-in user on the server. B can't see or search A's files." |
| 10 | 4:10 | Back as A: **Delete** the handbook. The answers that quoted it show "removed". Ask again: not found. | "Delete means gone: versions, chunks, vectors and quoted excerpts, in one transaction." |
| 11 | 4:40 | Optional: the terminal running `npm run check:lifecycle -w server` with all checks passing, or the README's "Biggest risks" section. | "Each promise is checked by a script. Biggest risk: on the free tier, Google may use the text sent to Gemini." |

Tips: zoom the browser to 110–125 % so the text is readable; hide bookmarks and extensions; one take per scene is fine, then cut them together.
