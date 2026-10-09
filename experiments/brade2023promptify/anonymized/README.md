# System X

A web app built from `design.json` (a Human-AI grammar design). It goes from a **theme** to **ideas**, then to
**image prompts** (written with help from a library of reference prompts), then to **generated images**. The
images are laid out on a **similarity map**, clustered and captioned, and the captions and clusters feed back
into **prompt refinement**.

![screenshot](docs/after-p8.png)

## Run

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
npm test           # unit tests for the deterministic tools
npm run typecheck
```

Every model step calls the local Claude Code CLI (`claude -p --output-format json`, started with `CLAUDECODE`
removed) through one function, `callModel` in `server/model.ts`. Swap `runProvider` there to change providers.
You can set the model for each role with `MODEL_1` … `MODEL_5` (defaults: sonnet for model_1 and model_3, haiku for the others).
`MODEL_CONCURRENCY` caps parallel CLI processes (default 4).

No image or embedding model is available, so:
- **model_3 (image generation)** has Claude draw each image as a sanitized SVG.
- **model_2 / model_4 (embeddings)** have Claude score each text or image on 24 fixed interpretable axes (`shared/axes.ts`).
- **model_4 (matching)** and **model_5 (captioning)** give Claude the SVG source.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `tool_1 compose` r1→r2 | `composeIdeationPrompt` — server/tools.ts |
| 1 | `model_1 expand~` r2→r3* | `expandIdeas` — server/steps.ts (`POST /api/ideas`) |
| 1 | `tool_1 compose` →r4, `tool_1 select` →r5 | `runIdeation` — web/flows.ts |
| 2 | `human specify` r6 | feedback input — web/components/IdeasPanel.tsx |
| 2 | `tool_1 compose` r7, `model_1 modify~` r3_2 | `composeRevisionRequest`, `reviseIdeas` (`POST /api/ideas/revise`) |
| 2 | `tool_1 compose` r4_2, `tool_1 select`, loop | `runIdeaRevision` — web/flows.ts (earlier lists kept as v1, v2, …) |
| 3 | `human select` r5 | idea chips — IdeasPanel.tsx |
| 4 | `tool_1 select` r8→r9*, `model_2 translate` r10* | `loadTable`, `selectPromptColumn`, `getPromptIndex` — server/dataset.ts; `embedTexts` — server/steps.ts |
| 5 | `human specify` r11 | description textarea — web/components/PromptPanel.tsx |
| 5 | `model_2 translate` r12, `tool_2 match` r13* | `embedTexts`, `topK` (`POST /api/prompts`) |
| 5 | `tool_1 compose` r14*, `model_1 expand~` r15*, `tool_1 select` r16 | `composePromptRequests`, `expandPrompts`, `runPromptWriting` |
| 6 | `human select` r16 from r15* | candidate list — PromptPanel.tsx |
| 7 | `human modify` r16 | prompt textarea, plus version history — PromptPanel.tsx |
| 8 | `human specify` r19 + r20 | web/components/GeneratePanel.tsx |
| 8 | `model_3 generate~` r21* | `generateImage` (`POST /api/generate`), `runGeneration` |
| 8 | `human select` r22 | click on the map — web/components/ImageMap.tsx |
| 8 | `model_5 generate~` r23, `model_4 match` r24* | `captionImages`, `matchKeywords` (`/api/caption`, `/api/match`), `analyzeSelected` |
| 8 | `tool_1 compose` r25*, `human select` r26 | `composeSuggestions` — web/tools/clusters.ts; chips — web/components/Inspector.tsx |
| 8 | `tool_1 compose` r27, `model_1 modify~` →r16 (loop) | `composeImageRefineRequest`, `rewritePrompt` (`/api/refine-image`) |
| 9 | `model_4 translate` r28* | `embedImages` (`/api/embed-images`), `runMapAnalysis` |
| 9 | `tool_3 translate` r29, `tool_1 modify` r30, `tool_1 compose` r31 | `pca2d`, `normalizeLayout` — web/tools/layout.ts; `ImageMap` |
| 10 | `tool_4 assign` r32*, `tool_1 compose` r31_2 + r33 | `assignClusters` — web/tools/kmeans.ts; cluster borders and legend in ImageMap |
| 11 | `human modify` r30_2, compose r31_3 | drag on the map — ImageMap.tsx |
| 12 | `human specify` r34, `tool_1 modify` r30_3 | spacing slider, `spreadLayout` |
| 13 | `model_5 generate~` r35*, `model_4 match` r36* | `runMapAnalysis` — web/flows.ts |
| 13 | `tool_1 compose` r37*, `tool_1 extract` r38*/r39* | `composeRecords`, `extractClusterTerms` — web/tools/clusters.ts |
| 14 | `human select` r40, `tool_1 extract` r41/r42, `human select` r43 | web/components/ClusterPanel.tsx |
| 14 | `tool_1 compose` r44, `model_1 modify~` r16_4 | `composeClusterRefineRequest`, `rewritePrompt` (`/api/refine-cluster`) |
| 15 | `human modify` r19 | "Avoid" field — GeneratePanel.tsx |
| 16 | `human select` r46*, `tool_1 select` r47*, compose r31_5 | prompt filter chips — ImageMap.tsx |
| 17 | `human select` r48*, `tool_1 modify` r21_2, compose r31_6 | shift-click + "Remove marked", `removeMarked` |

PLAN.md has the full table of representations. NOTES.md lists the decisions the design left open.
