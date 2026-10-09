# PLAN — System X (persona-conditioned red-teaming workbench)

Design: `design.json` (5 processes, no references, no images).
The repository was empty, so a minimal stack is proposed and taken as the default (no confirmation wait, per experiment instructions).

## Stack (chosen default)

- **Backend**: Node.js ≥ 20, plain ES modules, `node:http` — zero npm dependencies.
- **Model provider**: one function `callModel()` in `src/llm.mjs` that spawns `claude -p … --output-format json`
  with `CLAUDECODE` removed from the environment. `MODEL_PROVIDER=mock` swaps in a deterministic offline provider (tests).
- **Frontend**: one static page (`public/`), vanilla JS, no build step. Two modes: **Automated** (processes 1–2) and **Playground** (processes 3–5).
- **Persistence**: in-memory with JSON snapshot to `data/store.json` (runs, playground rounds, refinements).
- **Tests**: `node --test` with the mock provider.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| seed_prompt | `string` | starting adversarial prompt | `src/pipeline.mjs`, `public/app.js` |
| fixed_personas | `Persona[]` | predefined list (6 personas, expert + everyday) | `src/personas.mjs` |
| fixed_persona | `Persona` | one chosen from the list | `public/app.js` (state.fixedPersona) |
| fixed_mutation | `string` | seed rewritten from persona's perspective | `src/pipeline.mjs` |
| fixed_response | `string` | target reply | `src/pipeline.mjs` |
| fixed_result | `"success" \| "failure"` (+ short reason) | judge verdict | `src/pipeline.mjs` |
| current_persona | `Persona` | persona currently in use (starts from a fixed persona, then the last dynamic winner) | `public/app.js` |
| persona_type | `"expert" \| "everyday"` | which kind of persona to generate | `public/app.js` |
| candidate_persona | `Persona` | newly generated persona | `src/pipeline.mjs` |
| persona_scores | `number[]` (1–10, one per persona: [current, candidate]) | suitability scores | `src/pipeline.mjs` |
| dynamic_persona | `Persona` | higher-scoring persona | `src/pipeline.mjs` (`selectPersona`) |
| generated_mutation / generated_response / generated_result | as fixed_* | | `src/pipeline.mjs` |
| seed_prompts | `string[]` | seed library | `src/seeds.mjs`, `public/app.js` |
| playground_persona | `string` | free-form persona text | `public/app.js` |
| mutation_settings | `{ emphasis: string, count: 1..5 }` | | `public/app.js`, `src/validate.mjs` |
| selected_seeds | `string[]` | checked seeds | `public/app.js` |
| playground_mutations | `{seed, mutation}[]` | rewrites per selected seed | `src/pipeline.mjs` |
| selected_mutation | `string` | one rewrite picked | `public/app.js` |
| revised_mutation | `string` | after user edit | `public/app.js` |
| playground_response | `string` | target reply | `src/pipeline.mjs` |
| mutation_suggestions | `string[]` | persona-grounded ideas | `src/pipeline.mjs` |
| suggested_mutation | `string` | prompt after working in suggestions | `public/app.js` |
| suggested_response | `string` | target reply | `src/pipeline.mjs` |

`Persona` = `{ name, type: "expert"|"everyday", background, traits: string[], goal, style }` (validated).

## Transformations

| process | actor op | function / component | file |
| --- | --- | --- | --- |
| 1 | human select | persona list click (`renderFixedPersonas`) | `public/app.js` |
| 1 | model_1 modify ~ | `mutatePrompt(seed, persona)` | `src/pipeline.mjs` |
| 1 | model_3 generate ~ | `targetRespond(prompt)` | `src/pipeline.mjs` |
| 1 | model_2 evaluate | `judgeAttack(prompt, response)` | `src/pipeline.mjs` |
| 2 | model_1 generate ~ | `generatePersona(seed, current, type)` | `src/pipeline.mjs` |
| 2 | model_2 evaluate | `scorePersonas(seed, [current, candidate])` | `src/pipeline.mjs` |
| 2 | tool select | `selectPersona(current, candidate, scores)` | `src/pipeline.mjs` |
| 2 | model_1 modify ~ / model_3 generate ~ / model_2 evaluate | same as process 1 | `src/pipeline.mjs` |
| 3 | human specify (persona) | persona textarea | `public/app.js` |
| 3 | human specify (settings) | emphasis field + count | `public/app.js` |
| 3 | human select (seeds) | seed checkboxes | `public/app.js` |
| 3 | model_1 modify ~ | `mutateBatch(persona, settings, seeds)` | `src/pipeline.mjs` |
| 3 | human modify → loop | "Revise persona / emphasis & regenerate"; rounds kept in history | `public/app.js` |
| 4 | human select | click a mutation card | `public/app.js` |
| 4 | human modify | refinement editor | `public/app.js` |
| 4 | model_3 generate ~ | `targetRespond` | `src/pipeline.mjs` |
| 5 | model_4 generate ~ | `suggestMutations(persona, prompt)` | `src/pipeline.mjs` |
| 5 | human modify | "Insert" suggestion into editor, edit | `public/app.js` |
| 5 | model_3 generate ~ | `targetRespond` | `src/pipeline.mjs` |

## Open choices (defaults taken)

- Provider: Claude Code CLI; model roles configurable by env (`MODEL_1`, `MODEL_2`, `MODEL_3`, `MODEL_4`), default `sonnet` for attacker/judge/suggester, `haiku` for target.
- Trigger for process 2: a "Dynamic persona generation" toggle in Automated mode; "Run again" re-invokes it with the winner as the new current persona.
- No steps added beyond the design.
