# PLAN — System X

The design has 23 processes, no goal/description/representation descriptions, no references and no images.
Reading the identifiers: it is a **C-programming help assistant for students** with two generations of the
same tool (`_v1` processes 15–23 driven by `model_1`, `_v2` processes 1–14 driven by `model_2`). Model-generated
code is "hidden": it is never shown to the student; v2 translates it to pseudocode, v1 returns only suggestions.

Confirmation steps were answered with the recommended defaults below (controlled experiment, no waiting).

## Stack (repository was empty)

| Concern | Choice |
| --- | --- |
| Frontend | Vite + React 18 + TypeScript, plain CSS |
| Backend | Express + TypeScript (run with `tsx`) |
| Model provider | `claude -p --output-format json` subprocess, `CLAUDECODE` removed, behind `callModel()` in `server/model.ts` |
| Output validation | `zod` schemas per model operation, one retry on invalid JSON |
| Persistence | threads in client state; usefulness feedback appended to `data/feedback.jsonl` |
| Tests | `vitest` for deterministic tool steps |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| general_question (v1/v2) | `string` | student's question | `src/views/GeneralQuestion.tsx` |
| general_prompt | `string` | composed prompt | `server/prompts.ts` |
| general_answer | `string` (markdown) | answer prose | `shared/types.ts` |
| general_hidden_code / context_hidden_code / write_hidden_code / hidden_fixed_code | `string` (C code) | kept server-side only, never sent to UI | `server/pipelines.ts` |
| *_function_names | `string[]` | C library functions used | `shared/types.ts` |
| general_followup_suggestions | `string[]` | suggested follow-up questions | `shared/types.ts` |
| general_thread | `Thread {id, version, mode, turns[]}` | conversation record | `shared/types.ts` |
| *_annotated_pseudocode | `string` | pseudocode lines with `#> explanation` markers | `server/tools.ts` |
| *_pseudocode, *_pseudocode_explanations | `string`, `LineExplanation[]` | clean pseudocode + per-line explanation records | `shared/types.ts` |
| pseudocode_line_selection / code_line_selection / selected_fix_location | `number \| null` | selected line index | `src/components/*` |
| selected_*_explanation | `string` | explanation for the selected line | `src/components/*` |
| c_documentation_database | `CDoc[]` | ~70 C standard library entries | `server/cdocs.ts` |
| general_function_documentations | `CDoc[]` | matched entries | `shared/types.ts` |
| selected_documented_function / selected_function_documentation | `string`, `CDoc` | clicked function and its doc | `src/components/FunctionDocs.tsx` |
| context_code, context_question, context_prompt (record) | `string`, `string`, `{code, question}` | Question-from-code inputs | `src/views/ContextQuestion.tsx` |
| program_requirements, write_code_prompt | `string` | Help-write-code inputs | `src/views/HelpWrite.tsx` |
| explain_code, explain_prompt (record), explained_code, code_summary, code_line_explanations | code, `{code}`, code with `//#>` comments, string, `LineExplanation[]` | Explain code | `src/views/ExplainCode.tsx` |
| buggy_code_1 → buggy_code_2 | string → normalized string | tool_1 modify normalizes tabs/CRLF/trailing space | `server/tools.ts` |
| debug_context, fix_prompt (record), fix_summary | strings / `{code, context}` | Help fix | `src/views/HelpFix.tsx` |
| code_line_matches | `LineMatch[] {buggyLine, fixedLine, kind}` | line diff | `server/tools.ts` |
| code_change_labels | `('unchanged'|'modified'|'removed'|'missing_after')[]` | per-line label | `shared/types.ts` |
| annotated_buggy_code_1/2 | code with `//@label` then `//#> explanation` markers | | `server/tools.ts` |
| line_fix_explanations | `LineExplanation[]` | per-line fix hints | `shared/types.ts` |
| followup_question, followup_prompt (record), followup_answer | string, `{thread, question}`, string | follow-ups | `src/components/ThreadView.tsx` |
| selected_followup_question_1 → _2 | string | clicked suggestion, then edited | `src/components/ThreadView.tsx` |
| usefulness_feedback | `{threadId, turnIndex, rating, comment}` | | `server/index.ts` |
| marked_general_answer_v1 → general_answer_v1 + general_keywords_v1 | `[[keyword]]` markup → prose + `string[]` | | `server/tools.ts` |
| selected_*_keyword, example_request / documentation_request (categorical), keyword_question | string, enum, string | keyword popover | `src/components/KeywordAnswer.tsx` |
| keyword_example_code, keyword_example_explanation, generated_keyword_documentation, keyword_answer | strings | | `src/components/KeywordAnswer.tsx` |
| context_answer_v1 | string | | `src/views/ContextQuestion.tsx` |
| program_subgoals_v1, write_pseudocode_v1 | `string[]`, string | | `src/views/HelpWrite.tsx` |
| fix_suggestions_v1 | `string[]` | | `src/views/HelpFix.tsx` |

## Transformations (process order)

| # | Actor op | Function | File |
| --- | --- | --- | --- |
| 1 | tool_1 compose → model_2 generate~ → tool_1 compose | `composeGeneralPromptV2`, `generalGenerateV2`, `composeThread` | `server/prompts.ts`, `server/pipelines.ts`, `server/tools.ts` |
| 2 | model_2 translate~ → tool_1 extract | `translateToPseudocode`, `extractAnnotated` | `server/pipelines.ts`, `server/tools.ts` |
| 3 | human select → tool_1 select | `LineExplainer` hover/click, `selectExplanation` | `src/components/LineExplainer.tsx` |
| 4 | tool_3 match | `matchFunctionDocs` | `server/cdocs.ts` |
| 5 | human select → tool_1 select | `FunctionDocs` chip click | `src/components/FunctionDocs.tsx` |
| 6 | human specify → compose → model_2 generate~ → model_2 translate~ → extract | `contextV2` | `server/pipelines.ts` |
| 7 | compose → model_2 generate~ → model_2 translate~ → extract | `writeV2` | `server/pipelines.ts` |
| 8 | compose → model_2 expand~ → extract | `explainV2` | `server/pipelines.ts` |
| 9 | human select → tool_1 select | `LineExplainer` on code | `src/components/LineExplainer.tsx` |
| 10 | human specify → tool_1 modify → compose → model_2 modify~ → tool_2 match → tool_1 assign → model_2 expand~ → tool_1 extract | `fixV2`, `normalizeCode`, `diffLines`, `assignLabels`, `extractAnnotated` | `server/pipelines.ts`, `server/tools.ts` |
| 11 | human select → tool_1 select | `LineExplainer` on annotated buggy code | `src/components/LineExplainer.tsx` |
| 12 | human specify → compose → model_2 generate~ → compose (loop) | `followupV2` | `server/pipelines.ts`, `src/components/ThreadView.tsx` |
| 13 | human select → human modify → compose → model_2 generate~ → compose | suggestion chips fill an editable box, then `followupV2` | `src/components/ThreadView.tsx` |
| 14 | human evaluate | thumbs + comment → `POST /api/feedback` | `src/components/ThreadView.tsx`, `server/index.ts` |
| 15 | compose → model_1 generate~ → tool_1 extract → compose | `generalV1`, `extractKeywords` | `server/pipelines.ts`, `server/tools.ts` |
| 16 | human specify → compose → model_1 generate~ | `contextV1` | `server/pipelines.ts` |
| 17 | compose → model_1 decompose~ | `writeV1` | `server/pipelines.ts` |
| 18 | compose → model_1 expand~ → extract | `explainV1` | `server/pipelines.ts` |
| 19 | human specify → compose → model_1 modify~ → tool_1 select | `fixV1`, `selectSuggestions` | `server/pipelines.ts`, `server/tools.ts` |
| 20–22 | human select keyword → human specify (category / question) → compose → model_1 generate~ | `keywordExample`, `keywordDocs`, `keywordQuestion` | `server/pipelines.ts`, `src/components/KeywordAnswer.tsx` |
| 23 | human specify → compose → model_1 generate~ → compose (loop) | `followupV1` | `server/pipelines.ts` |

Process 2 is triggered automatically when process 1 returns hidden code; process 4 is triggered automatically when
function names are present. Processes 3, 5, 9, 11 are pure client interactions.

## Open choices (defaults taken)

- **Two versions**: a top-level `v1 / v2` switch; each has five modes (General question, Question from code, Help write code, Explain code, Help fix code).
- **model_1 vs model_2**: separate system prompts and CLI model aliases (`MODEL_1` / `MODEL_2` env vars, both default `sonnet`).
- **Layout**: header with version switch, mode tabs, request form on the left, results on the right.
- **Hidden code**: never sent to the browser.
