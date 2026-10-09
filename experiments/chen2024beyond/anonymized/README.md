# Insight-to-Comic

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in `design.json` ("System X"). Starting from a question, a dataset
and some example insights, the app generates insights from the data and ranks them. You re-weight the ranking, choose
one insight and edit it. The app then turns it into a data story and storyboard, illustrates the passages you pick,
and you arrange the drawings into a comic strip.

## Run

```bash
npm install
npm run dev          # API on :8787 + Vite UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

You need the `claude` CLI on your PATH and logged in. Every model call runs `claude -p --output-format json`, with
`CLAUDECODE` removed from the environment (`src/server/llm.ts`, `callModel()`). You can set the model for each role
with `MODEL_1` and `MODEL_2`, and the CLI path with `CLAUDE_BIN`.

```bash
npm run typecheck && npm test
node scripts/ui-walkthrough.mjs   # drives a running app through all three processes (Playwright), writes docs/p*.png
```

## Design → code

| Process | Transformation | Code |
|---|---|---|
| P1 | `[tool compose]` r1+r2+r3 → r4 | `composeAnalystPrompt` in `src/server/tools.ts` |
| P1 | `[model_1 generate]~` r4 → r5_1 | `generateSpecs` in `src/server/models.ts` |
| P1 | `[model_1 modify]~` r5_1 → r5_2 | `repairSpecs` (schema repair; problems found by `validateSpec`) |
| P1 | `[model_1 modify]~` r5_2 → r5_3 | `refineSpecs` (sharpen and diversify) |
| P1 | `[tool execute]` r5_3 → r6_1 | `executeSpec` in `src/server/execute.ts` |
| P1 | `[tool compose]` r6_1 → r7_1 | `composeResultSentence` in `tools.ts` |
| P1 | `[model_1 modify]~` r7_1 → r7_2 | `polishInsights` in `models.ts` |
| P1 | `[tool evaluate]` → r8_1 | `evaluateInsights` in `src/shared/evaluate.ts` |
| P1 | `[tool rank]` → r9_1 | `rankInsights` in `evaluate.ts` |
| P2 | `[human specify]` → r10_1 | weight sliders and keyword field, `src/client/P2Rank.tsx` |
| P2 | `[tool evaluate]` → r8_2, `[tool rank]` → r9_2 | `evaluateInsights` / `rankInsights` with r10, re-run live |
| P2 | `[human select]` → r11_1, `[human modify]` → r11_2 | "Select" on a card, then the editable textarea in `P2Rank.tsx` |
| P3 | `[model_1 generate]~` r11_2 → r12 + r13_1 | `generateStory` in `models.ts` |
| P3 | `[human modify]` r13_1 → r13_2 | storyboard editor in `src/client/P3Comic.tsx` |
| P3 | `[human select]` → r14 | panel checkboxes and "Add highlighted passage" in `P3Comic.tsx` |
| P3 | `[tool compose]` r14 → r15 | `composeIllustrationPrompts` in `tools.ts` |
| P3 | `[model_2 generate]~` r15 → r16 | `illustrate` in `models.ts` (illustrator role, SVG output, `sanitizeSvg`) |
| P3 | `[human compose]` r16 → r17 | composition controls and `buildCompositionSvg` in `src/client/compose.ts` |

The planning document is `PLAN.md`. Decisions the design left open are listed in `NOTES.md`.
