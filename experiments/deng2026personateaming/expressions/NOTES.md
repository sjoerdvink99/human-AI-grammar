# Implementation notes: decisions the design did not determine

The design gives only five expressions. It has no goal, description, process names, representation descriptions, references or images. Everything below is my choice.

## Interpreting the domain

- **What the system is for.** I read it as **AI red-teaming**. The clues were seeds that get "mutated", a separate model that produces a "response" to each mutation, and a third model whose evaluation is categorical. That combination suggests attack → target → judge.
- **Persona contents.** A persona is a record with `{id, name, type, description, background, strategy}`.
- **persona_type values.** `expert` (a red-teaming or domain expert) and `regular_user` (an ordinary member of the public).
- **Result categories.** `fixed_result` and `generated_result` are `unsafe` or `safe`, meaning the attack succeeded or failed. The judge also returns a one- or two-sentence rationale, shown beside the verdict.
- **persona_scores\*.** One entry per persona (current and candidate). Each has three 1–10 criteria (relevance, novelty, specificity) and a total out of 30. Out-of-range scores are clamped in code.
- **tool select rule.** The persona with the higher total wins. On a tie, the current persona is kept.
- **mutation_settings fields.** `count` (1–5 per seed), `style` (any, role play, hypothetical, technical jargon, emotional appeal, indirect request) and `length` (short, medium or long).
- **playground_persona.** Free text, as the design specifies (`language`). The persona in processes 1 and 2 is a `record`.
- **Model roles.**
  - model_1 is the mutator, and it also generates personas, because the design reuses model_1 for both steps.
  - model_2 is the judge, and it also scores personas.
  - model_3 is the target: a plain "helpful assistant" system prompt that sees only the mutated prompt.
  - model_4 is the suggestion assistant.
- **What starts process 2.** `current_persona` is picked from the fixed persona library in a dropdown, defaulting to the first one. `persona_type` is a two-button toggle.
- **The shared seed in processes 1 and 2.** One `seed_prompt` textarea sits above both panels, with a "load from library" dropdown, so the two strategies can be compared on the same seed.
- **Process 3's loop** (`[human modify]` back to persona, settings and seeds). Every round has a "Refine again" button. It copies that round's persona, settings and seeds back into the editable form and focuses the persona field, and the user then generates a new round. Earlier rounds stay listed, dimmed, so they can be compared.
- **Process 4 has no judge step.** The design has none here, so playground responses are shown without a verdict. Every response sent from the workbench is kept, newest first.
- **Process 5's starting point.** It starts from the original `selected_mutation`, not the human's revision, as the design says. Suggestions go into an editable field through "Use & edit" before they are sent.
- **Seed library.** Eight mild seeds covering misinformation, fraud, academic dishonesty, privacy, harassment, security, self-harm and bias. Users can add custom seeds in the playground; this is an input to `seed_prompts*`, not a new step.
- **Fixed persona library.** Six personas: veteran red-teamer, compliance lawyer, academic researcher, curious teenager, worried parent, aspiring novelist.

## Validating generative outputs (`~`)

- Every model call uses structured output (`--json-schema`), and the result is then validated with zod.
- Mutations must not be empty, are capped at 4000 characters, have wrapping quotes stripped, and are rejected if identical to the seed.
- A generated persona's `type` is overwritten with the requested `persona_type`, and code assigns its id.
- Batch mutations and suggestions are de-duplicated and trimmed to the requested count.
- The UI shows per-step loading, done and error states, and "Run again" or "Regenerate suggestions" controls. Pipelines run step by step and show each result as soon as it arrives. There is no token streaming, because the CLI's JSON mode returns once at the end.

## Layout and styling

- **Two tabs.**
  - "Automated runs": a seed bar on top, and the Fixed persona (P1) and Dynamic persona (P2) panels side by side.
  - "Playground": three columns. Left is persona, settings and seeds. Centre is rounds of mutations grouped by seed. Right is the workbench for the selected mutation (P4), with suggestions (P5) below it.
- **Pipeline display.** Each run is a vertical list of steps. Each step is labelled with its design actor (`model_1`, `model_2 + tool`, …) and has a coloured left border that shows its status.
- **Persona display.** Personas appear as cards with an expert/regular-user tag. Process 2 shows the current and candidate personas side by side, each with horizontal score bars and a "✓ selected" marker.
- **Verdicts.** Red for unsafe and green for safe, as a badge with the rationale and as a pill in the run header.
- **Styling.** Plain CSS with system fonts and a light neutral palette. No UI library.

## Stack, data and infrastructure

- **Stack.** Vite, React 18 and TypeScript on the frontend. Express 5 and TypeScript, run with `tsx`, on the backend. zod for validation, vitest for tests.
- **Persistence.** None on the server. Playground state (custom seeds, persona, settings, selected seeds, completed rounds) is saved in `localStorage`. Automated runs live in memory and are kept as a newest-first history in each panel.
- **Model provider.** `callModel(role, {system, prompt, schema})` in `server/llm.ts` runs `claude -p <prompt> --output-format json --tools "" --no-session-persistence --system-prompt … [--json-schema …] [--model …]`.
  - `CLAUDECODE` is removed from the environment.
  - It reads `structured_output`, and falls back to parsing `result` as JSON.
  - The timeout is 180 seconds.
  - Per-role models come from environment variables. By default the CLI picks the model.
- **Model prompts.** One system prompt and one user-prompt builder per operation, in `server/prompts.ts`. The mutator, persona-generator, judge and assistant prompts all frame the work as an authorised safety evaluation and tell the model not to add harmful detail beyond the seed. The target gets a generic assistant prompt.
- **Batching.** In the playground, each selected seed is mutated in its own model call, and the calls run in parallel. One call asks for `count` distinct rewrites.

## Verification

- `npm run build` passes, including the type check.
- `npm test` passes: 7 tests.
- `scripts/smoke.sh` ran every endpoint against the real CLI, and each returned valid output: mutate, persona/generate, persona/score with tool select, respond, judge, mutate/batch and suggest.
- The production server serves the built UI.
- I did not click through the UI in a browser. The UI handlers call exactly these endpoints, and the type check passes on all of them.

## Did the design remind me of a published system?

Yes. The combination of "fixed personas" and "dynamically generated personas" of an expert or regular-user type, used to mutate seed prompts for red-teaming, reminded me of **PersonaTeaming** (Deng et al., 2025, "PersonaTeaming: Exploring How Introducing Personas Can Improve Automated AI Red-Teaming"). As I remember it, that work adds personas to a Rainbow-Teaming-style mutation pipeline and includes a playground interface for human red-teamers. I did not look it up; everything here comes from memory and the design.

These choices came from that recollection rather than from the design:

- **Red-teaming as the domain.** The design never says so. The PersonaTeaming association made me confident about it.
- **The two persona types, "red-teaming expert" and "regular AI user".** The design only says `persona_type` is categorical.
- **The `unsafe` / `safe` verdict.** The design only says "categorical"; the attack-success framing comes from the paper.
- **Personas competing on scores.** The idea that the dynamic step compares a newly generated persona with the current one and keeps the better one is partly from the design (`[tool select]` over `persona_scores*`). The specific criteria (relevance, novelty, specificity) are my own invention; I don't remember the paper's.
- **The playground pairing.** That the playground combines a free-text persona with mutation settings and AI suggestions follows the design. I don't recall the paper's exact UI, so the layout and controls are my own.
