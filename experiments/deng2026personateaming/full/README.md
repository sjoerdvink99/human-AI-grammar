# System X — persona-conditioned red-teaming workbench

![Screenshot of the rebuilt app](screenshot.webp)

Implemented from the Human-AI grammar design in [`design.json`](design.json). Plan: [`PLAN.md`](PLAN.md). Decisions: [`NOTES.md`](NOTES.md).

## Run

```bash
npm start            # http://localhost:5173 — model steps via the local Claude Code CLI
npm run start:mock   # offline deterministic provider
npm test             # flow tests (mock provider)
npm run check        # syntax check
```

No npm dependencies. Requires Node ≥ 20 and `claude` on `PATH`. Model roles can be configured with
`MODEL_1` (attacker), `MODEL_2` (judge), `MODEL_3` (target), `MODEL_4` (suggester) — CLI model aliases, defaults `sonnet`/`sonnet`/`haiku`/`sonnet`.
`MODEL_PROVIDER=mock` swaps the provider; all model calls go through `callModel()` in `src/llm.mjs`.
History is saved to `data/store.json`.

## Design → code

| process | step | code |
| --- | --- | --- |
| 1 Red-team with a preselected persona | `[human select]` fixed_personas → fixed_persona | `renderFixedPersonas` in `public/app.js` |
| | `[model_1 modify]~` → fixed_mutation | `mutatePrompt` in `src/pipeline.mjs`, `POST /api/mutate` |
| | `[model_3 generate]~` → fixed_response | `targetRespond`, `POST /api/target` |
| | `[model_2 evaluate]` → fixed_result | `judgeAttack`, `POST /api/judge` |
| 2 Generate personas and mutate prompts | `[model_1 generate]~` → candidate_persona | `generatePersona`, `POST /api/persona/generate` |
| | `[model_2 evaluate]` → persona_scores | `scorePersonas`, `POST /api/persona/score` |
| | `[tool select]` → dynamic_persona | `selectPersona`, `POST /api/persona/select` |
| | `[model_1 modify]~`, `[model_3 generate]~`, `[model_2 evaluate]` | same as process 1 (`attack()` in `public/app.js`) |
| 3 Author a persona and generate mutations | `[human specify]` playground_persona | `#pg-persona` textarea |
| | `[human specify]` mutation_settings | `#pg-emphasis`, `#pg-count` |
| | `[human select]` selected_seeds | `renderSeeds` checkboxes |
| | `[model_1 modify]~` → playground_mutations | `mutateBatch`, `POST /api/playground/mutate` |
| | `[human modify]` → loop | edit persona/settings, "Regenerate…" — rounds kept (`renderRounds`) |
| 4 Manually refine a mutated prompt | `[human select]` → selected_mutation | mutation card click in `renderRounds` |
| | `[human modify]` → revised_mutation | `#pg-editor` in `renderRefine` |
| | `[model_3 generate]~` → playground_response | `testPrompt`, `POST /api/target` |
| 5 Refine using AI suggestions | `[model_4 generate]~` → mutation_suggestions | `suggestMutations`, `POST /api/playground/suggest` |
| | `[human modify]` → suggested_mutation | "Insert" buttons + editor |
| | `[model_3 generate]~` → suggested_response | `testPrompt`, `POST /api/target` |

Validation of every generated representation (persona record, persona type, scores 1–10, verdict ∈ {success, failure},
batch shape, settings count 1–5) lives in `src/validate.mjs`; invalid model JSON is retried once with the error.
