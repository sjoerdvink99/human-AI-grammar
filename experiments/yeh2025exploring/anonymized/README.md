# System X — embedding-space explorer

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). Explore a text corpus on a 2-D map of an
embedding space, cluster and filter it, learn interpretable features, and create new texts by
steering, interpolating or rewriting — then see where the new texts land on the map.

## Run

```bash
npm install
npm start          # http://localhost:3000
npm test           # unit tests for the deterministic tools
npm run check      # syntax check
```

Requires the `claude` CLI on PATH (all model steps call `claude -p --output-format json`
with `CLAUDECODE` removed). `CLAUDE_MODEL` (default `haiku`) and `CLAUDE_TIMEOUT_MS` can be set.
Embeddings are cached in `data/cache.json`.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | model_1 translate (texts → embeddings) | `server/models.js` `embedTexts` |
| 1, 8–10 | tool_1 translate (embeddings → 2-D) | `server/tools.js` `fitPCA` / `projectPCA`; `/api/corpus`, `/api/place` |
| 1 | tool_2 translate (coords → map) | `public/app.js` `renderMap` |
| 1 | human select (point → r5, r6) | `public/app.js` `selectPoint` |
| 2 | tool_3 assign | `server/tools.js` `kmeans` |
| 2 | model_2 generate~ | `server/models.js` `nameClusters` |
| 3 | human specify (r9) | Filter tab form |
| 3 | tool_2 select | `server/tools.js` `filterTexts`; map dimming |
| 4 | model_1 translate | `embedTexts` |
| 4 | model_3 train | `server/tools.js` `trainSAE` (local sparse autoencoder) |
| 4 | tool_4 match (top texts) | `server/tools.js` `topTexts` |
| 4 | model_4 generate~ | `server/models.js` `labelFeatures` |
| 5 | tool_4 match (activations r16) | `server/tools.js` `matchFeatures` |
| 5 | human specify (r17, r18) | Steer tab sliders + strength |
| 5 | tool_5 modify | `server/tools.js` `steer` |
| 5, 6 | model_5 translate (embedding → text) | `server/models.js` `invertEmbedding` |
| 5 | model_6 modify~ | `server/models.js` `polish` |
| 6 | human select (region r22) | “Brush region” mode on map |
| 6 | tool_4 match (texts in region) | `server/tools.js` `inRegion` |
| 6 | human specify (r24, r25) | Interpolate tab |
| 6 | model_1 translate (r26) / tool_5 interpolate | `embedTexts`, `server/tools.js` `interpolate` |
| 6 | model_6 modify~ | `server/models.js` `polishEach` |
| 7 | model_6 generate~ (r30) | `server/models.js` `suggestVariations` |
| 7 | human specify (r31, r32) / model_6 generate~ (r33) | Rewrite tab; `server/models.js` `rewrite` |
| 8–10 | model_1 translate, tool_1 translate | `/api/place` |
| 8–10 | tool_2 compose | overlay layer in `renderMap` |
| 8–10 | human modify (r37, r41, r45) | Results tab (edit / remove / export) |

The model provider is a single function, `callModel` in `server/llm.js`.
