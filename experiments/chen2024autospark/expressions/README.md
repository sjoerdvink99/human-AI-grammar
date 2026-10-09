# Kansei Design Studio (System X)

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from the Human-AI grammar design in `design.json`. Designers mine affective (Kansei) words from
car reviews and build a semantic network. They then grow a thinking map from a target feeling, pull reference cars for a
Kansei path, extract and edit design features, and compose and edit a prompt. From the prompt they generate concepts,
compare concepts with references in an embedding layout, and inspect which regions relate to a prompt keyword before
refining the prompt.

## Run

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Requires the Claude Code CLI (`claude`) on the PATH and logged in. Every model step calls `claude -p --output-format json`
with `CLAUDECODE` removed from the environment (see `server/llm.ts`). Environment options:

| Variable | Default | Meaning |
|---|---|---|
| `MODEL_MAIN` | `sonnet` | CLI model for extraction, refinement, expansion, prompt writing, generation, image embedding |
| `MODEL_FAST` | `haiku` | CLI model for word embeddings (model_2) |
| `MODEL_CONCURRENCY` | `4` | parallel CLI processes |
| `DATA_DIR` | `./data` | session, media and embedding cache |
| `PORT` | `3001` | API port |

Checks: `npm run typecheck`, `npm test` (deterministic tools), `npm run build`.

## Design → code

Model steps live in `server/models.ts`, tools in `server/tools.ts`, routes in `server/index.ts`, UI in `web/src/`.

| Process | Transformation | Code |
|---|---|---|
| 1 | `[model_1 extract]` | `model1Extract` + `tool1Aggregate` · `POST /api/p1/mine` |
| 1 | `[tool_1 select]` | `tool1SelectFrequent` (min mentions / top N) |
| 1 | `[model_1 modify]~` | `model1Modify` · also `POST /api/p1/refine` to regenerate |
| 1 | `[human select]` | word checkboxes in `NetworkView.tsx` |
| 1 | `[tool_1 compose]` | `tool1ComposeNetwork` · `POST /api/p1/network` |
| 2 | `[tool_2 compose]` | `tool2InitMap` · `POST /api/p2/start` |
| 2 | `[model_2 translate]` | `model2Embed` (16 semantic-differential scales, `server/axes.ts`) |
| 2 | `[tool_1 match]` | `tool1MatchWords` (cosine top-k) |
| 2 | `[model_3 expand]~` | `model3Expand` |
| 2 | `[tool_2 compose]` | `tool2AddWords` |
| 2 | `[human select]` → loop | node click + "Expand from this word" · `POST /api/p2/expand` |
| 3 | `[human select]` kansei_path | node click (root→node path highlighted) + "Find references for path" |
| 3 | `[tool_1 match]` | `tool1MatchImages` · `POST /api/p3/recommend` |
| 3 | `[tool_2 compose]` | `tool2AddImages` |
| 3 | `[human select]` chosen_references | `ReferencesPanel` |
| 3 | `[model_4 extract]~` | `model4ExtractFeatures` · `POST /api/p3/extract` |
| 3 | `[tool_2 compose]` | `tool2AddFeatures` |
| 3 | `[human select]` + `[human modify]` | `FeaturesPanel` checkboxes + inline editing · `POST /api/p3/candidates` |
| 4 | `[model_3 compose]~` | `model3ComposePrompt` · `POST /api/p4/suggest-prompt` |
| 4 | `[human modify]` | prompt textarea in `GeneratePanel` |
| 4 | `[model_5 generate]~` | `model5Generate` (SVG concepts) · `POST /api/p4/generate` |
| 4 | `[human select]` + `[tool_2 compose]` | "add to map" · `tool2AddGenerated` · `POST /api/p4/choose` |
| 5 | `[tool_2 compose]` | upload · `tool2AddImported` · `POST /api/p5/upload` |
| 5 | `[human select]` → `[model_4 extract]~` → `[tool_2 compose]` | "extract features" · `POST /api/p5/extract` |
| 5 | `[human select]` | imported feature checkboxes · `tool2MarkFeatures` · `POST /api/p5/select` |
| 6 | `[human specify]` | mode toggles in `CompareView.tsx` |
| 6 | `[model_6 translate]` | `model6EmbedImages` · `POST /api/p6/layout` |
| 6 | `[tool_3 translate]` | `tool3Layout` (PCA or two fixed axes) |
| 6 | `[human select]` | click thumbnail in the layout |
| 7 | `[human select]` | design + prompt keyword click in `InspectView.tsx` |
| 7 | `[tool_4 decompose]` | `tool4Decompose` (3×3 occlusion masks) · `POST /api/p7/heatmap` |
| 7 | `[model_6 translate]` | `model6EmbedImages` (original + masks) + `model6EmbedText` (keyword) |
| 7 | `[tool_4 evaluate]` | `tool4Evaluate` (similarity drop per masked cell) |
| 7 | `[tool_4 translate]` | `tool4Heatmap` |
| 7 | `[human modify]` → `[model_5 generate]~` → loop | "Refine prompt" + "Generate again" (`/api/p4/generate`); rounds and prompt history are kept |
