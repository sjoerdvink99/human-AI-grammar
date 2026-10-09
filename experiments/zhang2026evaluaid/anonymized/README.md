# Review Workspace

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from the Human-AI grammar design in `design.json` ("System X"). Reviewers
evaluate a pool of documents against a rubric. A model breaks the rubric down into review
questions and finds verbatim evidence for each one. The reviewer explores a document, compares
passages with the rest of the pool, scores the document, and writes a review with model help.

## Run

```bash
npm install
npm start            # http://localhost:3000
npm test             # deterministic tools + API with mocked models
npm run check        # syntax check of all modules
```

Model steps call the locally installed Claude Code CLI (`claude -p --output-format json`), started
with `CLAUDECODE` removed from the environment. Everything goes through
`server/model.js#callModel()`. Settings: `MODEL_1` (default `sonnet`), `MODEL_2` (default `haiku`),
`MOCK_MODEL=1` (offline mock), `PORT`, `STATE_FILE` (default `data/state.json`).

Optional browser walk-through of processes 2–6 (Playwright must be installed somewhere):
`PLAYWRIGHT_DIR=/dir/containing/node_modules node scripts/ui-walkthrough.mjs http://localhost:3000 out/`

## Usage

1. Edit the **Rubric** (r1) and **Documents** (r2). Sample data is loaded on first run.
2. **Analyze pool**: this runs process 1.
3. Click a document and a review question. The evidence is highlighted in the text (r7) and shown
   in the minimap above it (r8).
4. Select text in the document to open a toolbar: **Compare with pool** (process 3), **Explain**
   (process 4), **+ Strength** / **+ Weakness** (process 6).
5. Use the **Scores** tab to score the document on the rubric (process 5).
6. Use the **Review** tab to pick a recommendation, generate drafts, choose one, edit it (the
   "changed by you" meter updates as you type), then approve and submit, which also downloads it
   as Markdown. **Reject draft** sends you back to the candidate drafts.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[model_1 decompose]~` r1 + r2* → r3* | `decomposeAspects` — server/model1.js |
| 1 | `[model_1 extract]` → r4* | `extractEvidence` (+ `locateQuote` substring check, server/tools.js) — server/model1.js; job in `POST /api/analyze` |
| 2 | `[human select]` → r5 | document list, `li[data-doc]` — public/app.js |
| 2 | `[human select]` → r6 | review-question list / minimap row — public/app.js |
| 2 | `[tool_1 translate]` → r7 + r8 | `renderEvidenceView`, `renderEvidenceMap` — public/tool1.js |
| 3 | `[human select]` → r9 | text selection + toolbar, `selectionAction` — public/app.js |
| 3 | `[model_2 translate]` → r10 + r11* | `embedTexts` — server/model2.js |
| 3 | `[tool_2 match]` → r12* | `cosineMatch` — server/tools.js (`POST /api/similarity`) |
| 3 | `[tool_1 translate]` → r13 | `renderSimilarityChart` — public/tool1.js |
| 4 | `[model_1 generate]~` r5 + r9 → r14 | `explainPassage` — server/model1.js (`POST /api/explain`) |
| 5 | `[human evaluate]` r5 + r1 → r15* | Scores tab, `PUT /api/scores/:docId` — public/app.js, server/index.js |
| 6 | `[human select]` → r17*, r18* | "+ Strength"/"+ Weakness" — public/app.js |
| 6 | `[human specify]` → r19 | recommendation buttons — public/app.js |
| 6 | `[tool_3 match]` r16* → r20* | `retrieveExemplars` — server/tools.js (`POST /api/exemplars`) |
| 6 | `[model_1 generate]~` → r21* | `draftReviews` — server/model1.js (`POST /api/drafts`) |
| 6 | `[human select]` → r22_1 | "Use this draft" — public/app.js |
| 6 | `[human modify]` → r22_2 | review textarea (r22_1 kept under "Original draft") — public/app.js |
| 6 | `[tool_1 evaluate]` → r23 | `editScore` — public/tool1.js |
| 6 | `[human evaluate]` → r24 | Approve & submit / Reject draft — public/app.js |
| 6 | `[tool_1 execute]` → r25 | `exportReview` + `POST /api/reviews` — public/tool1.js, server/index.js |

See PLAN.md for the table of representations and NOTES.md for the decisions the design left open.
