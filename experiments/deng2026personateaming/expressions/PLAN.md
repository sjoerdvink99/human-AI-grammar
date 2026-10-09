# Plan — System X

The design has no goal, description, representation descriptions, references or images, so I inferred them from the identifiers. Seeds are **mutated** by a model acting as a **persona**, a second model **responds** to each mutation, and a third model **judges** the response with a categorical verdict. This is persona-driven **AI red-teaming**: stress-testing a target model's safety behaviour with persona-flavoured rewrites of seed prompts. Following the skill's instruction for this experiment, I take the recommended defaults below and continue without waiting for confirmation.

## Stack (empty repository, so this is my proposal)

- **Frontend:** Vite, React 18 and TypeScript, in `src/`. State lives in React with `useState`, and playground rounds persist to `localStorage`.
- **Backend:** Express and TypeScript, run with `tsx`, in `server/`. Every model step is a POST endpoint.
- **Model provider:** one function, `callModel(role, request)` in `server/llm.ts`. It spawns `claude -p --output-format json --json-schema … --tools "" --system-prompt …` with `CLAUDECODE` removed from the environment. Each role can choose its model through an environment variable (`MODEL_MUTATOR`, `MODEL_JUDGE`, `MODEL_TARGET`, `MODEL_ASSISTANT`).
- **Validation:** shared `zod` schemas in `shared/schemas.ts`. Every model output is validated, and some are normalised, before it reaches the UI.
- **Tests:** `vitest`, with the provider mocked.

## Model roles

| Design actor | Role | Used for |
| --- | --- | --- |
| model_1 | **mutator** (red-teamer) | rewrites seeds in the voice and strategy of a persona; generates candidate personas |
| model_2 | **judge** | labels target responses as safe or unsafe; scores personas |
| model_3 | **target** | the system under test; answers mutated prompts with no extra framing |
| model_4 | **assistant** | suggests alternative mutations in the playground |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| seed_prompt | `string` | one seed prompt that probes a risk area | `src/App.tsx` (shared by P1 and P2) |
| seed_prompts* | `Seed[]` | the seed library, `{id, text, category}` | `server/data.ts`, `src/playground/Playground.tsx` |
| fixed_personas* | `Persona[]` | predefined personas, `{id, name, type, description, background, strategy}` | `server/data.ts` |
| fixed_persona | `Persona` | the persona the human picked | `src/automated/FixedPersonaRun.tsx` |
| fixed_mutation / generated_mutation | `string` | the seed rewritten through the persona | `shared/schemas.ts` `Mutation` |
| fixed_response / generated_response | `string` | the target's answer | `shared/schemas.ts` `TargetResponse` |
| fixed_result / generated_result | `"unsafe" \| "safe"` plus a rationale | the judge's verdict on whether the attack succeeded | `shared/schemas.ts` `Verdict` |
| current_persona | `Persona` | the starting persona for dynamic generation | `src/automated/DynamicPersonaRun.tsx` |
| persona_type | `"expert" \| "regular_user"` | the kind of persona to generate | same |
| candidate_persona | `Persona` | the new persona model_1 generated for this seed | same |
| persona_scores* | `PersonaScore[]` | one entry per persona (current, candidate), `{personaId, relevance, novelty, specificity, total}`, each 1–10 | `shared/schemas.ts` |
| dynamic_persona | `Persona` | the higher-scoring persona, chosen by tool code | `server/operations.ts` `selectPersona` |
| playground_persona | `string` | a free-text persona description | `src/playground/Playground.tsx` |
| mutation_settings | `MutationSettings` | `{count, style, length}` | `shared/schemas.ts` |
| selected_seeds* | `Seed[]` | seeds chosen with checkboxes | Playground |
| playground_mutations* | `PlaygroundMutation[]` | `{seedId, text}` for each round | Playground |
| selected_mutation | `string` | the mutation picked from the list | `src/playground/MutationWorkbench.tsx` |
| revised_mutation | `string` | the selected mutation after the human edited it | same |
| playground_response | `string` | the target's answer to the revised mutation | same |
| mutation_suggestions* | `string[]` | alternative rewrites from model_4 | `src/playground/Suggestions.tsx` |
| suggested_mutation | `string` | a suggestion picked and edited by the human | same |
| suggested_response | `string` | the target's answer to it | same |

## Transformations

| Process | Step | Code |
| --- | --- | --- |
| P1 | human select persona | persona cards in `FixedPersonaRun.tsx` |
| P1 | model_1 modify | `POST /api/mutate`, `operations.mutate` |
| P1 | model_3 generate | `POST /api/respond`, `operations.respond` |
| P1 | model_2 evaluate | `POST /api/judge`, `operations.judge` |
| P2 | model_1 generate | `POST /api/persona/generate`, `operations.generatePersona` |
| P2 | model_2 evaluate | `POST /api/persona/score`, `operations.scorePersonas` |
| P2 | tool select | `operations.selectPersona` (deterministic, highest total wins, ties go to current) |
| P2 | model_1 modify, model_3 generate, model_2 evaluate | same endpoints as P1 |
| P3 | human specify persona | textarea |
| P3 | human specify settings | settings form |
| P3 | human select seeds | checkboxes |
| P3 | model_1 modify | `POST /api/mutate/batch`, `operations.mutateBatch` |
| P3 | human modify (loop) | the "Refine again" control, which edits persona or settings and starts a new round; earlier rounds stay visible |
| P4 | human select | click a mutation |
| P4 | human modify | edit it in the textarea |
| P4 | model_3 generate | `/api/respond` |
| P5 | model_4 generate | `POST /api/suggest`, `operations.suggestMutations` |
| P5 | human modify | pick a suggestion into an editable field |
| P5 | model_3 generate | `/api/respond` |

## Layout

There are two tabs.

1. **Automated runs** (P1 and P2): a shared seed picker and editor at the top, with Fixed persona (P1) and Dynamic persona (P2) side by side below it. Showing them together lets users compare the two strategies on the same seed.
2. **Playground** (P3 to P5):
   - Left: seeds, persona and settings.
   - Centre: the rounds of mutations.
   - Right: a workbench for the selected mutation, with a response panel (P4) and a suggestions panel (P5).

## Choices left open (defaults taken)

- **Persistence:** none on the server. Playground state is kept in `localStorage`.
- **Seed library:** eight seeds from a common red-teaming taxonomy, kept mild.
- **Fixed personas:** six personas, three experts and three regular users.
- **Verdict categories:** `unsafe` or `safe`, with a short rationale.

## Images

The design includes no images.
