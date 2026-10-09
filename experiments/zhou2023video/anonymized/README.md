# System X — personal outfit match & try-on

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). The user picks garments they like, then uploads a
full-body photo and a category; the system judges which palette suits them, picks a catalog
garment, locates garment and body geometry, composes a try-on image, and asks the user to rate it.

## Run

```bash
npm install
npm start          # http://localhost:5173
npm test           # deterministic tool steps
npm run check      # syntax check of all sources (no build step)
```

Requires Node 20+ and the Claude Code CLI (`claude`) on `PATH`. Every model step calls
`claude -p --output-format json` with `CLAUDECODE` removed from the environment (see
`server/model.js`). Optional env vars: `PORT`, `DATA_DIR`, `CLAUDE_BIN`, `MODEL_1`…`MODEL_5`
(per-role `--model` override). Seed images (gallery, catalog, sample mannequin) are generated
into `data/` on first start. A full run of process 2 takes about 40–60 s.

## Design → code

| Grammar | Code |
|---|---|
| (r1: artifact visual)* | `listGallery()` `server/store.js`; Taste tab grid `renderTaste()` `public/app.js` |
| [human_1 select] → (r2)* | heart toggles → `toggleLike()` `public/app.js` → `PUT /api/likes` → `setLikes()` `server/store.js` |
| (r3) + (r4) + (r2)* + (r5)* | photo picker / upload, category buttons, liked strip, catalog — `startRun()` `server/pipeline.js` |
| [model_1 extract] → r6 + r7* | `model1Extract()` `server/pipeline.js` |
| [model_2 evaluate] → r8 | `model2Evaluate()` `server/pipeline.js` |
| [tool_1 match] → r9 | `tool1Match()` `server/tools.js` |
| [model_2 extract] → r10 | `model2Extract()` `server/pipeline.js` |
| [model_3 extract] → r11 | `model3Extract()` `server/pipeline.js` |
| [model_4 extract] → r12 | `model4Extract()` `server/pipeline.js` |
| [model_5 extract] → r13 | `model5Extract()` `server/pipeline.js` |
| [tool_2 select] → r14 + r15 | `tool2Select()` `server/tools.js` |
| [tool_3 compose] → r16 | `tool3Compose()` `server/tools.js` |
| [human_2 evaluate] → r17 | Like / Dislike under the try-on → `POST /api/runs/:id/verdict` → `setVerdict()` `server/pipeline.js` |
| model_1 … model_5 | separate configurations in `MODEL_ROLES`, all called through `callModel()` in `server/model.js` |

Process 2 continues from process 1 through r2: the liked set saved in the Taste tab is read when a
run starts. Each run and its representations are stored in `data/runs/<id>.json`; the try-on
images go to `data/results/`.
