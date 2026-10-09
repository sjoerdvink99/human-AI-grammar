# PLAN — System X

The design (`design.json`) has no goal, description, representation descriptions,
references, or images. Only the four expressions are given. Everything below that
goes beyond role/medium/actor/operation is an inference, recorded here and in NOTES.md.

## Interpretation (recommended default, taken without waiting)

**System X = a learned visualization-quality checker ("chart linter").**

* Process 1 — *train*: a labelled corpus of charts (r1 + r2) → feature table (r3) → a model learns a
  linear quality model (r4 = feature weights).
* Process 2 — *assess*: a chart (Vega-Lite spec r5, dataset r6, field metadata r7, rendered image r8)
  → features (r9 data, r10 chart) → model picks applicable checks (r11*) → model scores them (r12)
  → the spec is executed and measured (r13) → scores are composed (r14) → labels assigned (r15)
  → an annotated report visual is rendered (r16).
* Process 3 — *label*: the human annotates the report (r17).
* Process 4 — *fix loop*: the human clicks a check in the report (r18), specifies a fix (r19),
  the spec is patched (r5_2), re-executed, re-composed, re-labelled, re-rendered (back to r16).

## Stack

| Concern | Choice |
| --- | --- |
| Backend | Node 20 + Express, TypeScript run with `tsx` |
| Frontend | React 18 + Vite + TypeScript |
| Chart execution / rendering | `vega` + `vega-lite` (server: headless SVG; client: `vega-embed` for PNG of r8) |
| Model provider | Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed) behind `callModel()` in `server/model.ts` |
| Persistence | in-memory session + JSON files in `data/` (trained weights, human labels) |
| Tests | vitest for deterministic tools |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 corpus | artifact tabular | rows `{id, spec}` — Vega-Lite specs with inline data | `shared/types.ts`, `data/corpus.json` |
| r2 corpusLabels | label tabular | rows `{id, quality}` quality ∈ [0,1] | `data/labels.json` |
| r3 featureTable | artifact tabular | rows `{id, …FEATURE_NAMES}` | `server/tools/extract.ts` |
| r4 weights | artifact numeric | `{bias, weights: Record<feature, number>}` | `server/model/train.ts` |
| r5 spec | artifact formal | Vega-Lite JSON (versioned r5_1, r5_2 …) | client state + `server/session.ts` |
| r6 dataset | artifact tabular | data rows | client state |
| r7 fieldMeta | artifact tabular | rows `{field, type, description}` | client state |
| r8 chartImage | artifact visual | PNG of the chart (rendered or uploaded) | client state |
| r9 dataFeatures | artifact numeric | numeric vector (data features) | `extract.ts` |
| r10 chartFeatures | artifact numeric | numeric vector (encoding features) | `extract.ts` |
| r11 selectedChecks | selection categorical* | check ids from fixed catalog `CHECKS` | `shared/checks.ts` |
| r12 modelScores | evaluation numeric | `{checkId: 0..1}` + overall | `server/model/evaluate.ts` |
| r13 metricScores | evaluation numeric | `{checkId: 0..1}` from executing spec | `server/tools/execute.ts` |
| r14 combinedScores | evaluation numeric | `{checkId: 0..1}` + overall | `server/tools/compose.ts` |
| r15 verdicts | label record | `{checks: {id: pass/warn/fail}, grade}` | `server/tools/compose.ts` |
| r16 report | artifact visual | SVG: chart + clickable scorecard | `server/tools/translate.ts` |
| r17 humanLabel | label record | `{rating, perCheck agree/disagree, comment}` | `client/Process3Label.tsx` |
| r18 selectedCheck | selection categorical | one check id (click in r16) | client |
| r19 fix | instruction record | `{op: set/remove, path, value}` | client form |

## Transformations

| # | actor op | implementation |
| --- | --- | --- |
| P1 | tool_1 extract | `extractFeatures()` `server/tools/extract.ts` |
| P1 | model train ~ | `trainWeights()` `server/model/train.ts` (Claude) |
| P2 | tool_1 extract | `extractFeatures()` |
| P2 | model select | `selectChecks()` `server/model/select.ts` (Claude) |
| P2 | model evaluate | `evaluateChecks()` `server/model/evaluate.ts` (Claude) |
| P2/P4 | tool_2 execute | `executeSpec()` `server/tools/execute.ts` |
| P2/P4 | tool_3 compose | `composeScores()` `server/tools/compose.ts` |
| P2/P4 | tool_3 assign | `assignVerdicts()` `server/tools/compose.ts` |
| P2/P4 | tool_4 translate | `renderReport()` `server/tools/translate.ts` |
| P3 | human assign | `LabelPanel` component |
| P4 | human select | click on check badge in r16 |
| P4 | human specify | `FixForm` component |
| P4 | tool_2 modify | `applyFix()` `server/tools/modify.ts` |

## Layout

Three tabs: **1 Train**, **2 Assess**, and a combined **Report** area (process 3 and 4 side by side with r16).
