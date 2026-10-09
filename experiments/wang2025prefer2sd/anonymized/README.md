# System X

![Screenshot of the rebuilt app](screenshot.webp)

A multimodal dataset explorer with similarity search and assisted labeling, built from the Human-AI grammar
design in [`design.json`](design.json). See [PLAN.md](PLAN.md) for how the opaque identifiers were interpreted and
[NOTES.md](NOTES.md) for every decision the design left open.

## Run

```bash
npm install
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # unit tests (no model calls; a fake CLI checks the model wrapper)
python3 scripts/make_sample.py   # regenerate the bundled sample (needs Pillow)
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from the env).
Answers are cached in `data/cache/`, so a rebuild with unchanged input is instant. Environment variables:
`CLAUDE_BIN` (path to the CLI), `MODEL_NAME` (passed as `--model`), `MODEL_TIMEOUT_MS`.

To swap the provider, replace `callModel()` in [`server/llm.js`](server/llm.js); every model step goes through it.

### Walkthrough

1. **Load sample** → **Build map** (takes a few minutes on first run: the image model looks at 36 images).
2. On the map, brush a **working set (r9)**, then switch the brush to **Focus set (r10)** and brush a few points.
3. Tab *2 · Similarity search*: click a focus item (r11), set weights / filters / criterion (r13), **Run search**.
   Change the spec and **Refine & rerun**; every round is kept in the rounds table for comparison.
4. Tab *3 · Assisted labeling*: define a label set, label a few working-set items (r19), **Run assist round**.
   Click an item in the review queue (r23 → r25), **Find similar items**, tick results, **Assign** → back to labeling.

### Input format

A CSV with columns `id`, `image` (file name of an uploaded image), `structure` (graph edges `a > b; b > c`) and any
number of metadata columns (numeric columns are detected automatically), uploaded together with the image files.

## Design → code map

| Process / step | Grammar | Code |
|---|---|---|
| P1.1 | `[tool_1 extract]` r1 + r2* → r3* + r4 | `extractR3R4` in `server/process1.js` (r1/r2 validated by `loadR1`) |
| P1.2 | `[model_1 translate]` r3* → r5* | `translateGraphs` in `server/process1.js` |
| P1.3 | `[model_2 translate]` r2* → r6* | `translateImages` in `server/process1.js` |
| P1.4 | `[tool_1 compose]` r4 + r5* + r6* → r7 | `composeR7` in `server/process1.js` |
| P1.5 | `[tool_2 translate]` r7 → r8* | `translateR8` (PCA, `server/vec.js`) |
| P1.6 | `[human select]` → r9 | map brush in "Working set" mode, `attachBrush` in `public/app.js`, `POST /api/select` |
| P1.7 | `[human select]` → r10 | map brush in "Focus set" mode, same |
| P2.1 | `[human select]` r10 → r11 | focus-set table click, `POST /api/p2/query` |
| P2.2 | `[tool_3 match]` → r12* | `matchR12` in `server/process2.js` |
| P2.3 | `[human specify]` → r13 | `specForm` in `public/app.js`, validated by `normalizeR13` |
| P2.4 | `[tool_3 select]` → r14* | `selectR14` |
| P2.5 | `[tool_3 compose]` → r15 | `composeR15` (weighted reciprocal-rank fusion) |
| P2.6 | `[model_3 evaluate]` → r16 | `evaluateR16` |
| P2.7 | `[tool_3 select]` → r17 | `selectR17` |
| P2.8 | `[tool_4 evaluate]` → r18 | `evaluateR18` |
| P2.9 | `[human modify]` → back to r12* + r13 | "Refine & rerun" button; rounds kept in `state.search.rounds` |
| P3.1 | `[human assign]` → r19 | label table, `POST /api/p3/labels`, `assignR19` in `server/process3.js` |
| P3.2 | `[model_4 assign]` → r20 + r21 | `assignR20R21` |
| P3.3 | `[tool_3 execute]` → r22 | `executeR22` (kNN classifier) |
| P3.4 | `[model_5 select]` → r23 | `selectR23` |
| P3.5 | `[tool_4 evaluate]` → r24 | `evaluateR24` |
| P3.6 | `[human select]` r23 → r25 | review-queue click, `POST /api/p3/review` |
| P3.7–P3.13 | `tool_3 match` … `tool_4 evaluate` (r12_2 … r18_2) | same functions as P2.2–P2.8, `POST /api/p3/review/run`; r13_2 prefilled from r13_1 |
| P3.14 | `[human assign]` → back to r9 + r19 | "Assign" in the review card, `POST /api/p3/review/assign`; versions kept in `r19History` |
