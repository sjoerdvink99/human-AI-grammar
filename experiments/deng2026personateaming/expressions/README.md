# System X — persona-driven red-teaming

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json`. Seed prompts are rewritten (mutated) by an attacker model acting as a persona. A target model answers each mutation, and a judge model labels the answer as safe or unsafe. A playground lets a human red-teamer write personas, generate and edit mutations, and get AI suggestions.

## Run

```bash
npm install
npm run dev            # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Every model step goes through `callModel()` in `server/llm.ts`. That function runs the local Claude Code CLI (`claude -p --output-format json`) with `CLAUDECODE` removed from its environment. To pick a model per role, set `MODEL_MUTATOR`, `MODEL_JUDGE`, `MODEL_TARGET`, `MODEL_ASSISTANT` or `MODEL_DEFAULT` (for example `haiku` or `sonnet`). To use a different provider, replace the body of `callModel()`.

- `npm test`: unit tests for output validation and the tool-select step, with the provider mocked.
- `npm run typecheck`: the type checker.
- `scripts/smoke.sh [base-url]`: calls every endpoint against the real model provider.

## Design → code

Model roles:

- **model_1** is the mutator / persona generator (`mutator`).
- **model_2** is the judge (`judge`).
- **model_3** is the target (`target`).
- **model_4** is the suggestion assistant (`assistant`).

Prompts are in `server/prompts.ts`. Output validation is in `server/operations.ts` and `shared/schemas.ts`.

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Fixed persona | `[human select]` fixed_personas* → fixed_persona | persona cards, `src/automated/FixedPersonaRun.tsx` |
| 1 | `[model_1 modify]~` → fixed_mutation | `POST /api/mutate` → `operations.mutate` |
| 1 | `[model_3 generate]~` → fixed_response | `POST /api/respond` → `operations.respond` |
| 1 | `[model_2 evaluate]` → fixed_result | `POST /api/judge` → `operations.judge` |
| 2 Dynamic persona | `[model_1 generate]~` → candidate_persona | `POST /api/persona/generate` → `operations.generatePersona` |
| 2 | `[model_2 evaluate]` → persona_scores* | `POST /api/persona/score` → `operations.scorePersonas` |
| 2 | `[tool select]` → dynamic_persona | `operations.selectPersona`, run in the same request |
| 2 | `[model_1 modify]~`, `[model_3 generate]~`, `[model_2 evaluate]` | same as process 1, in `src/automated/DynamicPersonaRun.tsx` |
| 3 Playground | `[human specify]` playground_persona | persona textarea, `src/playground/Playground.tsx` |
| 3 | `[human specify]` mutation_settings | settings form (count, style, length) |
| 3 | `[human select]` selected_seeds* | seed checkboxes |
| 3 | `[model_1 modify]~` → playground_mutations* | `POST /api/mutate/batch` → `operations.mutateBatch` |
| 3 | `[human modify]` (loop) | the "Refine again" button on each round; earlier rounds stay listed |
| 4 | `[human select]` → selected_mutation | click a mutation |
| 4 | `[human modify]` → revised_mutation | editable textarea, `src/playground/MutationWorkbench.tsx` |
| 4 | `[model_3 generate]~` → playground_response | "Send to target" → `/api/respond` |
| 5 | `[model_4 generate]~` → mutation_suggestions* | `POST /api/suggest` → `operations.suggestMutations`, `src/playground/Suggestions.tsx` |
| 5 | `[human modify]` → suggested_mutation | "Use & edit" a suggestion, then edit it |
| 5 | `[model_3 generate]~` → suggested_response | "Send to target" → `/api/respond` |
