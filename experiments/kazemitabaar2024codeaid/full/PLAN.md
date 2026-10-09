# Plan — System X (C programming assistant, V1 + V2)

Repository was empty apart from `design.json`. The design lists no representation descriptions, no references and no images, so contents below are inferred from the goal and process descriptions.

## Stack (default taken, no confirmation round)

- Backend: Node 20, built-in `node:http` (no dependencies, no install step). ES modules.
- Frontend: one static page, vanilla JS + CSS, no build step.
- Models: `server/model.js#callModel()` — the single provider function. Spawns `claude -p --output-format json --json-schema … --system-prompt …` with `CLAUDECODE` removed from the environment. `model_1` (initial version) and `model_2` (redesigned version) are separate configurations (`MODEL_1`, `MODEL_2` env vars; defaults `haiku`, `sonnet`).
- Persistence: in-memory server-side session store (hidden code never leaves the server); feedback appended to `data/feedback.jsonl`.
- Tests: `node --test`.

## Representations

| id | type | contents | file |
|---|---|---|---|
| general_question_v2 / v1 | string | student's question | public/app.js (form), server/processes.js |
| general_prompt_v2 / v1 | string | system+user prompt | server/prompts.js |
| general_answer_v2 | string | prose answer, code fences stripped | server/processes.js |
| general_hidden_code_v2 | string (C) | server-only | server/store.js |
| general_function_names_v2 | string[] | C stdlib names | server/processes.js |
| general_followup_suggestions_v2 | string[] | 2–3 suggested questions | server/processes.js |
| general_thread_v2 / v1 | record `{id, version, mode, messages[], hidden{}, feedbackPending}` | conversation | server/store.js |
| *_annotated_pseudocode | string | `pseudo ||| explanation` lines | server/parse.js |
| *_pseudocode, *_pseudocode_explanations | string[] + `{line, explanation}[]` | display | server/parse.js |
| pseudocode_line_selection, code_line_selection, selected_fix_location | number | hovered line/marker | public/app.js |
| selected_*_explanation | string | looked up client-side | public/app.js |
| c_documentation_database | record per function `{name, header, prototype, usage, returns, example}` | data/c_docs.json |
| general_function_documentations | record[] | matched docs | server/cdocs.js |
| selected_documented_function / documentation | string / record | hover popover | public/app.js |
| context_code / context_question / context_prompt / context_answer / context_hidden_code | strings | Question from Code | server/processes.js |
| program_requirements / write_code_prompt / write_hidden_code | strings | Help Write Code | server/processes.js |
| explain_code / explain_prompt / explained_code / code_summary / code_line_explanations | Explain Code | server/processes.js, parse.js |
| buggy_code_v2_1 → _2 | string | raw → normalized code | server/normalize.js |
| debug_context | string | intended behaviour / error | form |
| hidden_fixed_code, fix_summary | string | server-only / shown | server/processes.js |
| code_line_matches | `{type:'match'|'del'|'add', a, b}[]` | LCS line alignment | server/diff.js |
| annotated_buggy_code_v2_1 → _2 | string | buggy code with `/*#n KIND*/` markers → markers with explanations | server/diff.js, processes.js |
| code_change_labels | `'added'|'removed'|'modified'` per marker | server/diff.js |
| line_fix_explanations | `{id, kind, lines, insertAfter, explanation}[]` | server/parse.js |
| usefulness_feedback | `{rating 1–5, reason?}` | data/feedback.jsonl |
| marked_general_answer_v1 / general_keywords_v1 | `[[kw]]` markup / string[] | server/parse.js |
| example_request / documentation_request | categorical button | public/app.js |
| keyword_example_code / explanation, generated_keyword_documentation, keyword_answer | strings | V1 inline exploration |
| program_subgoals_v1, write_pseudocode_v1 | string[] / string | V1 write |
| fix_suggestions_v1 | string[] | V1 fix (fixed code dropped) |

## Transformations (process order)

| # | step | function | file |
|---|---|---|---|
| 1 | tool_1 compose → model_2 generate~ → tool_1 compose | `composeGeneralPromptV2`, `generalQuestionV2`, `composeThread` | prompts.js, processes.js |
| 2 | model_2 translate~ → tool_1 extract | `translateToPseudocode`, `extractPseudocode` | processes.js, parse.js |
| 3,5,9,11 | human select (hover) → tool_1 select | `hover` handlers | public/app.js |
| 4 | tool_3 match | `matchFunctionDocs` | cdocs.js |
| 6 | human specify → compose → model_2 generate~ → translate~ → extract | `questionFromCodeV2` | processes.js |
| 7 | compose → generate~ → translate~ → extract | `helpWriteCodeV2` | processes.js |
| 8 | compose → model_2 expand~ → extract | `explainCodeV2`, `extractLineComments` | processes.js, parse.js |
| 10 | specify → tool_1 modify → compose → model_2 modify~ → tool_2 match → tool_1 assign → model_2 expand~ → extract | `helpFixCodeV2`, `normalizeCode`, `matchLines`, `assignChangeLabels`, `extractFixExplanations` | processes.js, normalize.js, diff.js, parse.js |
| 12/23 | specify → compose → generate~ → compose (loop) | `followUp` | processes.js |
| 13 | select suggestion → modify (edit in field) → compose → generate~ → compose | `suggestedFollowUp` | processes.js, app.js |
| 14 | human evaluate (mandatory gate) | `/api/feedback`, feedback modal | index.js, app.js |
| 15 | compose → model_1 generate~ → extract → compose | `generalQuestionV1`, `extractKeywords` | processes.js, parse.js |
| 16 | compose → model_1 generate~ | `questionFromCodeV1` | processes.js |
| 17 | compose → model_1 decompose~ | `helpWriteCodeV1` | processes.js |
| 18 | compose → model_1 expand~ → extract | `explainCodeV1` | processes.js |
| 19 | compose → model_1 modify~ → tool_1 select (drop code) | `helpFixCodeV1` | processes.js |
| 20–22 | select keyword → choose action → compose → model_1 generate~ | `keywordExample`, `keywordDocumentation`, `keywordQuestion` | processes.js |

## Images
None in the design.

## Open choices and defaults
- Layout: left sidebar (version switch V1/V2, five mode tabs), main column with input form on top and response cards below.
- V1 vs V2: a version toggle in the same app; each version has its own modes and model configuration.
- Feedback gate: in V2, every response card requires a 1–5 rating before any new request is allowed.
- Hidden code: stored in the server session only; API responses never contain it.
- Syntax highlighting: small built-in C tokenizer (no CDN).
