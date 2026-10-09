# System X — Rule Labeling Workbench

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in [`design.json`](design.json): a vision-language model
turns images into structured attribute records, the user labels a few images, and deterministic code learns
readable labelling rules, applies them to every image, scores them, and suggests what to look at next.
The user can loop (label more) or edit the rules directly.

## Run

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
# or: npm start      # build the UI and serve everything on http://localhost:3001
```

Requires the Claude Code CLI (`claude`) on the PATH and logged in; every model step goes through
`callModel()` in [`server/llm.ts`](server/llm.ts), which runs `claude -p --output-format json` with
`CLAUDECODE` removed from the environment. Optional env: `CLAUDE_MODEL`, `CLAUDE_BIN`, `PORT`, `DATA_DIR`.

Click **Load demo** for a generated dataset of 36 shape drawings (labels warm / cool / neutral, with known labels)
and 6 reference images, then **Extract attributes** (takes 1–3 minutes).

```bash
npm test             # unit tests (rules, learner, evaluation, extraction validation)
npm run typecheck
npm run build
```

## Design → code

| Grammar | Code |
|---|---|
| r1 artifact visual* (dataset images) | `Project.images`, `ImageGrid.tsx` |
| r2 artifact visual* (reference images) | `Project.references`, `SetupPanel.tsx` |
| r3 label categorical* (label set + known labels) | `Project.labels` |
| r4 instruction record (attribute spec) | `Project.attributeSpec`, `SetupPanel.tsx` |
| r5 instruction record (extraction settings) | `Project.extractionConfig`, `SetupPanel.tsx` |
| r6 artifact record* (attribute record per image) | `Project.records`, `AttributesPanel.tsx` |
| r7 artifact record* (attribute schema) | `Project.schema`, `AttributesPanel.tsx` |
| r8 / r14 selection visual* | `selection` state in `App.tsx`, set in `ImageGrid.tsx` |
| r9 label categorical* (your labels) | `Project.humanLabels`; snapshot per round `Round.humanLabels` |
| r10 artifact formal* (rules DSL) | `Round.rulesSource`; `shared/rules.ts` |
| r11 label categorical* (rule labels) | `Round.ruleLabels` |
| r12 evaluation numeric* (rule metrics) | `Round.evaluation`; `RulesPanel.tsx` |
| r13 selection record* (suggestions) | `Round.suggestions`; `RulesPanel.tsx`, "Suggested" filter |
| r15 evaluation numeric* (condition diagnostics) | `GET /api/diagnose`; `RuleEditor.tsx` |

| Process | Step | Code |
|---|---|---|
| 1 | `[human specify]` r4 + r5 | `SetupPanel.tsx` → `POST /api/extract` |
| 1 | `[model extract]~` → r6 + r7 | `server/extract.ts` `extract()` (schema prompt + batched record prompts, validated) |
| 2 | `[human select]` → r8 | `ImageGrid.tsx` (click, shift/⌘-click, drag box) |
| 2 | `[human assign]` → r9 | `LabelBar.tsx` (buttons, keys 1–9 / 0) → `POST /api/assign` |
| 2 | `[tool generate]` → r10 | `shared/rules.ts` `synthesize()` (called by `server/rounds.ts` `runLearnedRound`) |
| 2 | `[tool assign]` → r11 | `shared/rules.ts` `applyRules()` |
| 2 | `[tool evaluate]` → r12 | `server/evaluate.ts` `evaluateRules()` |
| 2 | `[tool select]` → r13 | `server/evaluate.ts` `suggest()` |
| 3 | same chain on r14 / r9_2 / r10_2 / r11_2 / r12_2, loops back | every further assign creates a new `Round`; `RoundsPanel.tsx` keeps, compares, and reverts rounds |
| 4 | `[tool evaluate]` → r15 | `server/evaluate.ts` `diagnose()` via `server/rounds.ts` `diagnoseCurrent()` |
| 4 | `[human modify]` → r10_3 | `RuleEditor.tsx` (highlighted editor, live validation) |
| 4 | `[tool assign]` → r11_3, `[tool evaluate]` → r12 | `server/rounds.ts` `runEditedRound()` via `POST /api/rules/apply` |
