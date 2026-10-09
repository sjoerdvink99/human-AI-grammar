# PLAN — implementing "System X" from design.json

The design gives only expressions (no goal, descriptions, representation texts, references or images).
The shape of the processes — a prompt refined by one model, a second model that *generates* a visual
plus a number, a tool that extracts a *collection of numerics* per prompt and translates them into a
visual, prompt-database exploration, weighted keywords, region-based editing and a version history —
reads as an **interactive text-to-image prompt workbench**. That is the interpretation used below.

Since no image model is available, every model step goes through the local Claude Code CLI
(`claude -p --output-format json`, CLAUDECODE removed) behind a single function `callModel()` in
`server/llm.ts`. "Images" are therefore **SVG illustrations** produced by the model. Each SVG element
is tagged with the indices of the prompt keywords it depicts (`data-k="0,2"`), which is what makes
per-keyword attention maps computable by a deterministic tool.

## Representations (inferred — the design has none)

| id | type | contents | file |
|---|---|---|---|
| r1 | instruction language | user's raw idea for an image | `src/App.tsx` (`rawPrompt`) |
| r2 | instruction language | refined prompt: comma-separated keywords (subject first, then modifiers); edited by the user (r2_2) | `src/types.ts` `Prompt`, `src/components/PromptPanel.tsx` |
| r3 | artifact visual | generated SVG image (r3_2 = region-edited) | `HistoryRecord.svg` |
| r4 | artifact numeric | generation seed | `HistoryRecord.seed` |
| r5 | artifact numeric* | one attention map (24×24 grid) per keyword | `HistoryRecord.attention` / `src/lib/attention.ts` |
| r6 | artifact numeric | alignment score = share of keywords visibly present (0–1) | `HistoryRecord.alignment` |
| r7 | artifact visual | heat-map strip: one heat-map per keyword | `HistoryRecord.heatmaps` |
| r8 | artifact record* | version history: one record per generation/edit | `src/types.ts` `HistoryRecord` |
| r9 | artifact record* | prompt database (bundled `data/prompts.json`, prompts + SVG images) | `server/tools.ts` |
| r10 | artifact tabular | modifier table: modifier, category, frequency | `server/tools.ts` `extractModifierTable` |
| r11 | artifact language* | popular modifiers shown as chips | `selectTopModifiers` |
| r12 | selection language | keyword picked to explore | `ModifierPanel.tsx` |
| r13 / r14 | artifact numeric / numeric* | semantic vectors of selection / of modifiers (12 named axes) | `server/models.ts` `embedTerms` |
| r15 / r16 | artifact language* | similar modifiers / contrasting modifiers | `server/tools.ts` `matchModifiers` |
| r17 | selection language | chosen replacement/addition | `ModifierPanel.tsx` |
| r18 | instruction language* | search terms | `GalleryPanel.tsx` |
| r19 / r20 | artifact visual* / language* | matching database images / their prompts | `searchDatabase` |
| r21 | selection visual | the clicked gallery image | `GalleryPanel.tsx` |
| r22 | artifact language | that image's prompt, split into keywords | `GalleryPanel.tsx` |
| r23 | selection language* | keywords picked from it | `GalleryPanel.tsx` |
| r24–r28 | as r3–r7 | regenerated round in process 5 | same types |
| r29 | selection language | keyword clicked in the attention view | `AttentionPanel.tsx` |
| r30 | artifact numeric | that keyword's map | `attention.ts` |
| r31 | selection language* | keywords whose maps overlap it (tool_4) | `attention.ts` `matchOverlapping` |
| r32 | artifact visual | overlay of the keyword map (+ overlapping keywords) on the image | `attention.ts` `overlay` |
| r33 | selection language* | keywords chosen for re-weighting | `WeightPanel.tsx` |
| r34 | instruction numeric | weight (0.3–2.0) | `WeightPanel.tsx` |
| r35–r39 | as r3–r7 | weighted round | same |
| r40 | selection spatial | rectangle on the image | `ImageView.tsx` |
| r41 | instruction language | edit instruction for the region | `ImageView.tsx` |
| r42 | selection categorical* | versions chosen for comparison | `HistoryPanel.tsx` |
| r43 / r44 / r45 | visual* / language* / visual* | their images / prompts / heat-map strips | `compose.ts` |
| r46 | artifact visual | composed comparison board (PNG) | `compose.ts` |

## Transformations

| process | step | code |
|---|---|---|
| 1 | model_1 modify (refine prompt) | `server/models.ts` `refinePrompt` → `POST /api/refine` |
| 1,5,7 | model_2 generate~ (SVG + seed) | `generateImage` → `POST /api/generate` |
| 1,5,7 | tool_3 extract (attention maps + alignment) | `src/lib/attention.ts` `extractAttention` |
| 1,5,7 | tool_1 translate (heat-maps) | `attention.ts` `renderHeatmaps` |
| 1 | tool_1 compose (history record) | `src/lib/compose.ts` `composeRecord` |
| 5,7,8 | tool_1 expand (append round to history, make current) | `compose.ts` `expandHistory` |
| 2 | tool_2 extract (modifier table) | `server/tools.ts` `extractModifierTable` |
| 2 | tool_1 select (top modifiers) | `server/tools.ts` `selectTopModifiers` |
| 3 | human select / model_2 translate / tool_1 match / human select / tool_1 modify | `ModifierPanel.tsx`, `embedTerms`, `matchModifiers`, `applyKeyword` |
| 4 | human specify / tool_1 match / human select / tool_1 extract / human select / tool_1 modify | `GalleryPanel.tsx`, `searchDatabase`, `splitKeywords`, `applyKeyword` |
| 5 | human modify (edit prompt) + regenerate | `PromptPanel.tsx` |
| 6 | human select / tool_1 extract / tool_4 match / tool_1 translate | `AttentionPanel.tsx`, `attention.ts` |
| 7 | human select / human specify / model_2 generate~ … | `WeightPanel.tsx` |
| 8 | human select (rect) / human specify / model_3 modify~ / tool_1 expand | `ImageView.tsx`, `editRegion` → `POST /api/edit` |
| 9 | human select / tool_1 extract / tool_1 compose | `HistoryPanel.tsx`, `compose.ts` `composeBoard` |

## Open choices and defaults taken
- Stack: Node 20, Express + TypeScript (tsx) backend, React + Vite + TypeScript frontend, Vitest.
- Model provider: Claude Code CLI via one `callModel()`; model roles model_1/2/3 have separate system prompts and can get separate `--model` via env.
- Images: SVG (sanitised, rendered through `<img>` data URLs so no script can run).
- Persistence: history in browser localStorage; prompt DB as a bundled JSON file (seeded by `npm run seed`).
- Layout: three columns — left: prompt + modifiers + database; centre: image + attention; right: history.
- Edits arriving from processes 3/4 change the *prompt editor draft*; the next "Generate" turns it into r2_2 (process 5).
