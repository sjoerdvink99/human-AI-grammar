# Rubric Labeler

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the "System X" design in `design.json`: label a dataset with an
LLM that is guided by a rubric (a tree of rules) you build and refine from examples.

## Run

Requires Node 20+ and a logged-in `claude` CLI (Claude Code) on the PATH.

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
# or
npm start          # builds, then serves UI + API on http://localhost:8787
npm test           # unit tests for the deterministic tool steps
npm run typecheck
```

Environment: `MODEL_1` (labeler, default `sonnet`), `MODEL_2` (criterion classifier,
default `haiku`), `MODEL_TIMEOUT_MS`, `PORT`.

All model calls go through `callModel()` in `server/llm.ts`, which runs
`claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE`
removed from the environment. Replace that one function to change provider.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| P1 inspect | `[human select]` r1 → r2 | row click, `src/components/DatasetView.tsx` |
| | `[model_1 generate]~` r1+r2 → r3+r4 | `labelExample()` `server/models.ts` (no rubric; label set + confirmed rows) via "Ask labeler" in `ExamplePanel.tsx` |
| P2 add rule | `[human specify]` → r5 | criterion textarea, `RuleBuilder.tsx` |
| | `[model_2 assign]` → r6 | `assignLabel()` `server/models.ts` |
| | `[human select]` → r7 | `LabelChoice` in `RuleBuilder.tsx` |
| | `[tool compose]` → r8_1 | `addRule()` `src/rubric.ts` |
| P3 refine | `[tool extract]` → r9 | `extractPath()` `src/rubric.ts` |
| | `[human select]` → r10 | clickable `RuleTree` in `Refiner.tsx` |
| | `[model_1 generate]~` → r11+r12 | `refineRule()` `server/models.ts` |
| | `[human select]` → r13 | `LabelChoice` in `Refiner.tsx` |
| | `[tool compose]` → r8_2 | `addChildRule()` `src/rubric.ts` |
| P4 edit | `[human modify]` r8_2 → r8_3 | `RubricView.tsx` (edit, add, move, delete, restore version) using `updateRule/deleteRule/moveRule/addChildRule` |
| P5 batch | `[tool select]` → r14* | `selectBatch()` `src/tools.ts` |
| | `[model_1 generate]~` → r15*+r16* | `labelExample()` with rubric + confirmed rows, `BatchReview.tsx` |
| | `[human modify]` → back to r1+r8_3 | correct labels, "Confirm labels into dataset" writes `Row.gold`; "Label next batch" loops |
| P6 test | `[human specify]` → r17 | `TestConfig` form, `TestRun.tsx` |
| | `[tool execute]` → r18* | `executeTest()` `src/tools.ts` |
| | `[model_1 generate]~` → r19*+r20* | `labelExample()` with rubric only, `TestRun.tsx` |
| P7 export | `[tool translate]` → r21 | `translateRubric()` `src/translate.ts`, shown in `ExportView.tsx` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the
design left open.
