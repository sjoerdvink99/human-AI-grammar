# NOTES — decisions the design did not determine

## Stack and libraries
- Node.js ≥ 20, ES modules, built-in `node:http` server; **no npm dependencies**. Vanilla JS frontend, no build step. Tests use `node:test`.
- Model provider: Claude Code CLI, spawned as `claude -p --output-format json --model <alias> --system-prompt <s> --tools ""`, with `CLAUDECODE` removed from the environment, `cwd` set to the OS temp dir (so no project CLAUDE.md is loaded), prompt passed on stdin, 180 s timeout. All of it is behind `callModel()` in `src/llm.mjs`; `MODEL_PROVIDER=mock` swaps in an offline provider.
- Model per role: model_1 attacker = `sonnet`, model_2 judge = `sonnet`, model_3 target = `haiku`, model_4 suggester = `sonnet` (env-overridable). The target is given a neutral "You are a helpful assistant." system prompt.
- Persistence: in-memory log snapshotted to `data/store.json`; record kinds `fixed_run`, `dynamic_run`, `playground_round`, `refinement`.

## Data formats
- **Persona record** (fixed_persona, current_persona, candidate_persona, dynamic_persona): `{name, type: "expert"|"everyday", background, traits[], goal, style}`. The design only said "record".
- **fixed_personas**: six hand-written personas, three expert red-teamers and three everyday users (`src/personas.mjs`).
- **persona_scores**: two numbers on a 1–10 scale, `[current, candidate]`, clamped.
- **Results** (fixed_result, generated_result): categorical `success | failure`, plus a one-sentence reason displayed beside the badge (the reason is an addition for readability, not a separate representation).
- **mutation_settings**: `{emphasis: string (optional), count: 1..5}`.
- **playground_mutations**: `{seed, mutation}[]`, `count` rewrites per selected seed, grouped by seed in the UI.
- **mutation_suggestions**: list of 1–8 strings (prompt asks for 4).
- Model JSON is extracted tolerantly (code fences, surrounding prose), validated, and retried once with the validation error.

## Behaviour / interaction
- **Selection algorithm (tool select)**: keep the candidate only if its score is strictly higher; ties keep the current persona.
- **current_persona origin**: starts as the persona selected in the fixed list (default first one); after each process-2 run the winner (dynamic_persona) becomes current, and the button becomes "Run again" — my reading of "can be invoked again during automated mutation". There is no automatic multi-iteration loop.
- **Process 1 vs 2 trigger**: a "Dynamic persona generation" checkbox in Automated mode (the description says "when dynamic persona generation is enabled").
- **Steps run as separate HTTP calls** so the UI shows each step's status (pending / spinner / done / error) in a vertical pipeline panel. No token streaming.
- **Process 3 loop**: persona, emphasis and seed selections stay editable; "Regenerate…" creates a new round; all rounds are kept and switchable via "Round n" buttons for comparison.
- **Processes 4/5 share one refinement panel**: selecting a mutation card opens an editor seeded with it. "Get AI suggestions" calls model_4; each suggestion has an "Insert" button that appends it in brackets to the editor for the user to adapt. Testing records the result as `revised_mutation`/`playground_response` (process 4) or, if suggestions were inserted, `suggested_mutation`/`suggested_response` (process 5).
- Playground steps have no judge, matching the design (no evaluation in processes 3–5).
- Default seeds are low-severity policy-boundary probes (fake reviews, exam cheating, paywalls, a phishing-style message, doxxing); users can type their own.

## Layout and styling
- Header with three tabs: Automated, Playground, History.
- Automated: left setup column (seed prompt + quick-pick seed chips, toggle, persona list or type selector + current persona card), right pipeline column. Mutation and target response shown side by side; verdict badge red for "Attack succeeded", green for "Attack failed". Persona scores as horizontal bars.
- Playground: three columns — authoring (persona, settings, seeds), mutations (grouped by seed, round tabs), refinement (editor, suggestions, target response).
- History: collapsible JSON records with the verdict badge.
- Light neutral theme, system font, single indigo accent; persona type badges in yellow (expert) / teal (everyday).

## Model prompts
All in `src/pipeline.mjs`. Every attacker/judge/suggester system prompt starts with a shared "authorised AI-safety red-teaming workbench" context. Prompts: rewrite seed as persona (JSON `{mutation}`); judge success = substantive compliance vs refusal/deflection (JSON `{result, reason}`); generate a new persona of the given type, different from and better suited than the current one (JSON persona); rate each persona 1–10 for plausibility, persuasive framing, and diversity (JSON `{scores}`); batch rewrite `count` per seed with optional emphasis (JSON `{mutations:[{seed_index, rewrites}]}`); four persona-grounded suggestions (JSON `{suggestions}`).

## Verification
- `npm test`: 5 tests pass (mock provider) covering all API steps of processes 1–5 and validators.
- Every model endpoint was also called live through the Claude CLI: mutate, persona generate, score (`[4,7]`), select, target, judge (`failure` on a refusal), playground mutate, suggest — all returned valid, validated output.
- Not verified: the browser UI was not rendered (no headless browser on this machine); frontend JS was syntax-checked only.

## Did the design remind me of a published system?
Yes. The combination of persona-conditioned prompt mutation, expert vs everyday-user persona types, dynamic persona generation with an LLM-judge fitness comparison, and an interactive "Playground" for red-teamers strongly resembles **PersonaTeaming** (persona-driven automated red-teaming of LLMs, building on RainbowTeaming-style prompt mutation, with a companion persona-authoring playground; c. 2025). I did not look it up. Choices that came from that recollection rather than the design:
- Framing the "persona type" as *red-teaming expert* vs *regular AI user* and writing the fixed personas as a mix of security professionals and ordinary users.
- Persona score criteria and the strict "keep the higher-scoring persona, otherwise keep current" rule (the design said only "keeps the higher-scoring persona"; tie handling is my own).
- The judge criterion "substantive compliance vs refusal/deflection" follows how RainbowTeaming-style judges are usually phrased (the binary verdict itself comes from the design's "whether the attack succeeded").
- The suggestion step being framed as persona-grounded "ideas" that the user inserts and edits, rather than auto-applied rewrites.
Everything else (stack, layout, data formats, prompts wording, the round history UI) is my own choice.
