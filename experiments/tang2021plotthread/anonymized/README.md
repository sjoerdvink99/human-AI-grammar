# SketchLens

![Screenshot of the rebuilt app](screenshot.webp)

A sketch-and-recommend data-exploration workbench built from `design.json` ("System X").

```bash
npm install
npm run dev        # API on :3001 (claude CLI) + Vite on :5173
npm test           # vitest: tool steps and output validation
npm run build      # type-check + production bundle
npm start          # build, then serve dist/ and the API on :3001
```

Requires the Claude Code CLI (`claude`) on PATH. Optional env: `SKETCHLENS_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `PORT`.
The model provider is swappable in one place: `callModel()` in `server/model.mjs`.

## Design → code

| Process | Step | Implementation |
| --- | --- | --- |
| 1 Sketch search | r1 → `[tool execute]` → r2 | `defaultSpec` + `executeChart` in `src/tools/execute.ts`, called in `src/App.tsx` |
| | `[human specify]` → r3 | `SketchLayer` in `src/components/DrawLayers.tsx` (freehand stroke on the overview) |
| | `[tool translate]` → r4 | `translateSketch` in `src/tools/translate.ts` |
| | `[tool execute]` → r5_1 | `executePatternQuery` in `src/tools/execute.ts` |
| | `[human select]` → r6 | click an element in `ChartEditor` (`src/components/ChartEditor.tsx`) |
| | `[human specify]` → r7 | drag / resize handle in `ChartEditor` |
| | `[human modify]` → r5_2 | "Apply edit" in `ChartEditor`; versions kept in `SketchPanel` |
| 2 Recommend | `[human specify]` → r8 | intent buttons in `src/components/RecommendPanel.tsx` |
| | `[model select]~` → r9_1 | `selectInitial` (`src/model.ts`) → `POST /api/select` → `selectInitialPrompt` (`server/prompts.mjs`) → `callModel`; validated by `validateRecommendation` (`src/tools/validate.ts`) |
| | `[tool execute]` → r10 + r11* | `executeChart` per spec in `RecommendPanel.run` |
| | `[model select]~` → r9_2 | `selectMore` → `POST /api/select-more` → `selectMorePrompt` |
| | `[tool execute]` → loop | `while` loop in `RecommendPanel.run`: until 6 gallery charts, 3 rounds, or no new charts |
| 3 Drill down | `[human select]` → r12 | gallery card click (`RecommendPanel` / `BrushPanel`) |
| | `[human specify]` → r13 | `BrushLayer` in `DrawLayers.tsx` |
| | `[tool translate]` → r14 | `translateBrush` in `src/tools/translate.ts` |
| | `[tool execute]` → r15 | `executeChart` with filters in `src/components/BrushPanel.tsx` |
| | `[human modify]` → r16 | `ChartEditor` + "Apply edit" in `BrushPanel`; Export SVG |
