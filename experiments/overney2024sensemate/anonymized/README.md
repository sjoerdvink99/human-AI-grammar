# System X — qualitative coding workbench

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, 9 processes). A researcher picks a document from a
corpus, codes it against a codebook, asks two model roles to suggest coded passages, reviews the
suggestions, inspects phrases, saves excerpts, judges related passages and codes text by hand.

## Run

Requires Node 20+ and the Claude Code CLI (`claude`) logged in. No API key is needed.

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
# or
npm start            # build, then serve UI + API on http://localhost:3001
npm run typecheck && npm test
```

Environment: `MODEL_1` (default `haiku`), `MODEL_2` (default `sonnet`), `CLAUDE_BIN`, `PORT`, `STORE_FILE`
(default `data/store.json`; delete it to reset to the seed data).

All model calls go through `callModel()` in `server/llm.ts`. It runs
`claude -p --output-format json --json-schema … --model … --system-prompt … --tools ""` with `CLAUDECODE`
removed from the environment. To use a different provider, replace that one function.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[human select]` r1* → r3 | document list, `App.tsx` (`setDocumentId`) |
| 1 | `[human assign]` → r4* | "Document codes" chips, `DocumentPane.toggleDocCode` → `PUT /api/documents/:id/codes` |
| 2 | `[human select]` r2 → r5 | codebook list, `App.tsx` (`setSelectedCode`) |
| 2 | `[tool extract]` → r6 + r7 | `extractCodeEntry()` in `server/tools.ts`, `GET /api/codebook/:codeId` |
| 3 | `[model_1 translate]` r3 → r8 | `scoreSalience()` in `server/pipeline.ts` (gutter bars in the reader) |
| 3 | `[model_2 extract]` → r9* | `extractSpans()` in `server/pipeline.ts` |
| 3 | `[model_2 assign]` → r10* + r11* | `assignCodes()` in `server/pipeline.ts` |
| 3 | `[tool compose]` → r12* | `composeSuggestions()` in `server/tools.ts`; trigger: "Suggest codes" → `POST /api/documents/:id/suggest` (NDJSON progress) |
| 4 | `[human select]` r12* → r13 | suggestion cards / highlights, `SuggestionPane` |
| 4 | `[human evaluate]` → r14 | Accept / Reject in `ReviewPanel` → `POST /api/suggestions/:id/verdict` |
| 5 | `[tool assign]` → r15 | `assignAppliedCode()` in `server/tools.ts`, run on each verdict; shown as "Applied from review" |
| 6 | `[human select]` → r16 | select text in the review quote, `ReviewPanel` |
| 6 | `[tool translate]` → r17 | `translatePhraseMap()` (SVG) → `POST /api/phrase-map` |
| 7 | `[human modify]` r16 → r18 | boundary nudge controls, `ExcerptEditor` |
| 7 | `[tool compose]` → r19 | `composeExcerpt()` → `POST /api/excerpts` |
| 8 | `[tool compose]` → r20* | `composeRelatedPassages()` → `GET /api/suggestions/:id/related` (after a verdict) |
| 8 | `[human evaluate]` → r21* | Applies / Doesn't apply → `POST /api/suggestions/:id/related-verdict` |
| 9 | `[human select]` → r22 | code picker (codes in r4* ∪ r12*), `DocumentPane` |
| 9 | `[human select]` → r23 | highlight text in the reader, `DocumentPane` |
| 9 | `[tool compose]` → r24 | `composeSegment()` → `POST /api/segments` |

Types for every representation are in `shared/types.ts`; the plan is in `PLAN.md`, the open decisions in `NOTES.md`.
