# PLAN — implementing "System X" from design.json

The design has no goal, no descriptions, no representation notes, no references and no images.
Only the three expressions are given, so the domain has to be inferred from their structure.

## Inferred domain

The design needs a domain where:

* a model writes **records** that a deterministic **tool executes** (P1: r5 → r6),
* the results are turned into **text**, polished, **scored with numbers** and **ranked**,
* a human **re-weights** the ranking, picks one text and edits it (P2),
* the chosen text is expanded into **text + a structured record**, the human picks **spans**, and a second, separate
  model turns them into **images**, which the human **composes** into a single visual (P3).

The reading where "tool execute" means something real is **data insights → data story → illustrated data comic**:

* Model-written records are **analysis specs** (filter / group-by / aggregate). A tool runs them on a CSV dataset.
* Result tables become insight sentences. These are polished, scored and ranked.
* The chosen insight becomes a short data story plus a storyboard record (panels and visual style). The user picks
  passages, and an illustrator model draws each one. The user arranges the drawings into a single comic strip.

Recommended default (taken): **"Insight-to-Comic"** — a single-page web app with three tabs, one per process.

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 | instruction language | the user's analysis question/goal ("What drives tips?") | `src/shared/types.ts` `R1Question` |
| r2 | instruction record | analysis settings: dataset id, audience, tone, number of candidates, columns of interest | `R2Settings` |
| r3 | artifact language* | example insight sentences (style exemplars) | `R3Example[]` |
| r4 | instruction language | composed prompt for the analyst model | `R4Prompt` |
| r5 (v1–v3) | artifact record* | analysis specs `{id,title,rationale,filters[],groupBy,agg,metricColumn,sort,limit}`: v1 = drafted, v2 = repaired against the schema, v3 = diversified/sharpened | `AnalysisSpec` |
| r6 | artifact record* | execution results `{specId,title,rows[{group,value,n}],overall,error?}` | `ExecResult` |
| r7 (v1–v2) | artifact language* | v1 = templated factual sentence per result; v2 = polished insight in the style of r3 | `InsightText` |
| r8 | evaluation numeric* | per-insight metric vector: conciseness, readability, specificity, novelty, plus a weighted total | `InsightScores` |
| r9 (v1–v2) | artifact language* | ranked insights (v1 default weights, v2 user weights) | `InsightText[]` ordered |
| r10 | instruction record | ranking weights per metric and an optional must-contain keyword | `R10RankSpec` |
| r11 (v1–v2) | artifact language | the selected insight (v1), after the user edits it (v2) | string |
| r12 | artifact language | short data story (narrative) expanding r11 | string |
| r13 (v1–v2) | artifact record | storyboard `{title, style, palette[], panels[{id,caption,scene}]}`, v2 = after the user edits it | `Storyboard` |
| r14 | selection language* | the passages the user picked: panel scenes or highlighted story spans | `string[]` |
| r15 | instruction language* | one illustration prompt per selection | `string[]` |
| r16 | artifact visual* | SVG illustrations, one per prompt | `{id,prompt,svg}[]` |
| r17 | artifact visual | the composed comic strip (arranged panels and captions), exportable as SVG | `Composition` |

## Transformations

| process | step | actor/op | implementation | file |
|---|---|---|---|---|
| P1 | r1+r2+r3 → r4 | tool compose | `composeAnalystPrompt()` | `src/server/tools.ts` |
| P1 | r4 → r5_1 | model_1 generate~ | `POST /api/p1/generate-specs` → `analyst.generateSpecs` | `src/server/models.ts` |
| P1 | r5_1 → r5_2 | model_1 modify~ | `POST /api/p1/repair-specs` (fix them against the dataset schema) | `models.ts` |
| P1 | r5_2 → r5_3 | model_1 modify~ | `POST /api/p1/refine-specs` (make them diverse and sharper) | `models.ts` |
| P1 | r5_3 → r6 | tool execute | `executeSpec()` over the CSV | `src/server/execute.ts` |
| P1 | r6 → r7_1 | tool compose | `composeResultSentence()` | `tools.ts` |
| P1 | r7_1 → r7_2 | model_1 modify~ | `POST /api/p1/polish` | `models.ts` |
| P1 | r7_2 → r8_1 | tool evaluate | `evaluateInsights()` | `src/shared/evaluate.ts` |
| P1 | r7_2+r8_1 → r9_1 | tool rank | `rankInsights()` with default weights | `evaluate.ts` |
| P2 | r9_1 → r10 | human specify | weight sliders and a keyword field | `src/client/P2Rank.tsx` |
| P2 | r9_1+r10 → r8_2 | tool evaluate | `evaluateInsights()` with r10 | `evaluate.ts` (client side) |
| P2 | → r9_2 | tool rank | `rankInsights()` | `evaluate.ts` |
| P2 | r9_2 → r11_1 | human select | "Use this insight" on a ranked card | `P2Rank.tsx` |
| P2 | r11_1 → r11_2 | human modify | editable textarea | `P2Rank.tsx` |
| P3 | r11_2 → r12+r13_1 | model_1 generate~ | `POST /api/p3/story` | `models.ts` |
| P3 | r13_1 → r13_2 | human modify | storyboard editor (style, palette, panel captions and scenes) | `src/client/P3Comic.tsx` |
| P3 | → r14 | human select | checkboxes on panels, plus highlighting text in the story | `P3Comic.tsx` |
| P3 | r14 → r15 | tool compose | `composeIllustrationPrompts()` | `tools.ts` |
| P3 | r15 → r16 | model_2 generate~ | `POST /api/p3/illustrate` → illustrator role (separate system prompt, outputs SVG) | `models.ts` |
| P3 | r16 → r17 | human compose | arrange, reorder, caption and lay out the panels, then export the SVG | `P3Comic.tsx` |

## Open choices and defaults taken

* **Model provider:** the local `claude -p --output-format json` CLI, run with `CLAUDECODE` removed, behind `callModel()` in
  `src/server/llm.ts`. model_1 is the "analyst/writer" role and model_2 is the "illustrator" role. They use separate system prompts.
* **Image generation:** no image API is available, so model_2 writes **SVG**. The output is validated and sanitised: it
  must be a single `<svg>`, and scripts and event handlers are stripped.
* **Stack:** TypeScript, an Express backend run with tsx, a React + Vite frontend, and vitest for the deterministic tools.
* **Data:** a bundled sample CSV (restaurant tips, generated deterministically) and a CSV upload option. Data is kept in server memory.
* **Persistence:** none beyond the browser session; state lives in React.
* **Layout:** three tabs (1 Generate insights · 2 Rank & choose · 3 Data comic). P1 shows every intermediate version.
