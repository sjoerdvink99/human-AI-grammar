# System X — stroke-based image editor

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). Paint strokes on an image to **add** content (sketch lines + colour),
or **subtract** content; models guess a prompt, extract edges, and repaint the masked region; you accept or discard.

## Run

```bash
npm install
npm start            # builds the frontend, serves app + API on http://localhost:8787
# or for development: npm run dev  (Vite on :5173 proxying /api to :8787)
npm test && npm run typecheck
```

Requires the Claude Code CLI (`claude`) on PATH and logged in. Optional env: `CLAUDE_MODEL` (e.g. `sonnet`),
`CLAUDE_BIN`, `PORT`. Each model call takes ~10 s – 2 min.

All model steps go through `callModel()` in `server/model.ts`, which runs `claude -p … --output-format json
--allowedTools Read` with `CLAUDECODE` removed from the environment. Swap that function to change provider.
Because the provider returns text only, models produce **SVG**, which the browser rasterizes and composites.

## Design → code

| Process | Transformation | Implementation |
|---|---|---|
| 1 Add | `[human specify]` → brush_strokes*, edit_settings | Add·sketch / Add·colour brushes on `#overlay`, Edit settings panel — `web/main.ts` (pointer handlers, `init`) |
| 1 Add | `[model_1 generate]~` → prompt_1 | `guessPrompt()` `server/steps.ts`, `POST /api/guess-prompt` |
| 1, 3 | `[model_2 extract]` → edges_1 | `extractEdges()` `server/steps.ts`, `POST /api/edges`; cached per image_1 version in `getEdges()` `web/main.ts` |
| 1 Add | `[tool translate]` → edge_condition, color_condition, mask | `translateAdd()` `web/conditions.ts` |
| 1, 2, 3 | `[model_3 modify]~` → image_2 / refined_image / subtracted_image | `modifyImage()` `server/steps.ts`, `POST /api/modify`; composited by `compositeResult()` `web/conditions.ts` |
| 1, 3 | `[human select]` → image_1 | Candidates panel, *Accept selected* / *Discard all* — `accept()`, `discard()` `web/main.ts` |
| 2 Refine | `[human modify]` prompt_1 → prompt_2 | Prompt textarea + *Regenerate with this prompt* — `runRefine()` `web/main.ts` |
| 3 Subtract | `[human specify]` → subtract_strokes*, subtract_settings | Subtract brush + Subtract settings panel |
| 3 Subtract | `[tool translate]` → subtract_* conditions | `translateSubtract()` `web/conditions.ts` |

Process orchestration: `runAdd()`, `runRefine()`, `runSubtract()` in `web/main.ts`. Accepted versions of image_1
are kept in the *Versions* strip (click to revert). See `PLAN.md` and `NOTES.md`.
