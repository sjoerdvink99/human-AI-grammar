# Plan — System X (LLM-as-a-judge criteria workbench)

The design has no goal, descriptions, representation notes, references or images. From the
expressions it is a tool where a person defines evaluation criteria, test responses and expected
labels, runs an LLM judge (with a positional-bias re-run), compares judge output to expectations,
and refines the criteria in a loop. Two modes (direct assessment, pairwise comparison), bulk runs
on CSV for each, and a catalog of example test cases.

Stack (empty repo → minimal): Vite + React + TypeScript frontend, Express (run with `tsx`)
backend, Vitest for the deterministic tools. Model calls go through one function,
`callModel()` in `server/llm.ts`, which shells out to `claude -p --output-format json` with
`CLAUDECODE` removed.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| direct_responses | `string[]` | responses under test | `shared/types.ts`, `web/DirectMode.tsx` |
| direct_context | `ContextVar[]` (record) | named context variables (e.g. question) | `shared/types.ts` |
| direct_criteria | `DirectCriteria` | name, description, options[{name, description}] | `shared/types.ts` |
| direct_expected | `(string\|null)[]` | expected option per response | `web/DirectMode.tsx` |
| direct_evaluator | `EvaluatorId` | judge model chosen from fixed set | `shared/types.ts` |
| direct_requests / direct_reordered_requests | `DirectRequest[]` | one judge request per response, with option order | `shared/tools.ts` |
| direct_assessments / direct_reordered_assessments | `string[]` | free-text judge reasoning | `server/models.ts` |
| direct_explanations | `string[]` | short explanation extracted from assessment | `server/models.ts` |
| direct_scores / direct_reordered_scores | `Record<option, number>[]` | per-option score 0..1 | `server/models.ts` |
| direct_judgments / direct_reordered_judgments | `string[]` | argmax option | `shared/tools.ts` |
| direct_results | `DirectResults` (table) | per-response row: expected, judgment, reordered judgment, bias, agreement, explanation | `shared/tools.ts` |
| pairwise_* | analogous; criteria = name+description; expected_ranks = `number[]`; requests per pair; winners = response index | `shared/*` |
| *_criteria_json | `CriteriaJson` | canonical, versioned JSON of the criteria | `shared/tools.ts` |
| bulk_*_responses | CSV rows | `response` (direct) or `response_*` columns (pairwise) + context columns | `shared/csv.ts` |
| bulk_*_results | table rows | one row per CSV row with judge output | `server/bulk.ts` |
| example_cases / selected_example / example_criteria / example_responses | `ExampleCase` | catalog record → criteria + responses | `server/examples.ts` |

## Transformations (process 1; process 2 identical with pairwise names)

| Step | Implementation | File |
| --- | --- | --- |
| human specify | context + criteria editors | `web/DirectMode.tsx` |
| human assign | expected-option buttons per response | `web/DirectMode.tsx` |
| human select | evaluator menu | `web/components.tsx` |
| tool compose | `composeDirectRequests()` | `shared/tools.ts` |
| model generate~ | `generateDirectAssessment()` | `server/models.ts` |
| model extract~ | `extractExplanation()` | `server/models.ts` |
| model evaluate | `scoreDirectOptions()` (structured JSON, validated) | `server/models.ts` |
| tool select | `selectJudgment()` (argmax) | `shared/tools.ts` |
| tool modify | `reorderDirectRequests()` (reverse option order) | `shared/tools.ts` |
| model generate~ / model evaluate / tool select | same functions on reordered requests | `server/pipeline.ts` |
| tool evaluate | `evaluateDirect()` → results table | `shared/tools.ts` |
| human modify (loop) | edit inputs, "Evaluate again"; earlier rounds kept in history | `web/DirectMode.tsx` |

Process 3/4: `translateCriteria()` (tool translate) and `executeBulk()` (tool execute) in
`shared/tools.ts` / `server/bulk.ts`, UI `web/Bulk.tsx`. Process 5: catalog in `server/examples.ts`,
selection in `web/Examples.tsx`, `extractExample()` loads criteria + responses into the mode.

## Open choices (defaults taken)

- Provider: Claude Code CLI; evaluator choices = `haiku`, `sonnet`, `opus` aliases (default haiku).
- Persistence: browser localStorage for workspace + rounds; no database.
- Layout: tabs per mode; left column criteria/context/evaluator, right column responses with
  inline results; results table and round history below; bulk panel inside each mode.
- Progress: server streams NDJSON events per step so each stage is visible.
- Tool modify: reverse the option order (direct) / swap A and B (pairwise).
