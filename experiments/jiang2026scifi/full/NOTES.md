# NOTES — decisions the design did not determine

The design (`design.json`) fixed the four processes, their steps, actors, and representation contents. Everything below was my choice.

## Stack and libraries
- **No dependencies.** Node 20 `node:http` server (`server/`), vanilla ES-module frontend with hand-rolled SVG links (`public/`), tests with `node:test`. Chosen because the repo was empty and the app is small; no build step.
- **Model provider:** Claude Code CLI behind one function, `callModel({role, system, prompt, schema})` in `server/llm.js`. Runs `claude -p <prompt> --output-format json --model <alias> --system-prompt <…> --json-schema <…> --tools "" --no-session-persistence` with `CLAUDECODE` removed from the environment. Reads `structured_output` from the JSON envelope, and falls back to parsing JSON out of `result`. Provider can be swapped with `MODEL_PROVIDER` / the `providers` map.
- **model_1 vs model_2:** separate system prompts and separate model settings (`MODEL_1`, `MODEL_2`, both `sonnet` by default). model_2 is framed as a "strict continuity editor".
- **Semantic retrieval:** the design says "back-end semantic retrieval" without an embedding model. I used local TF-IDF cosine similarity with a small stemmer and stop-word list. Trope name and category are weighted ×2.
- Browser automation for my own verification used a temporary `playwright-core` install outside the repo. It is not a project dependency.

## Data formats
- **canvas:** `{version, blocks[], links[]}`. Block `{id, kind: 'world'|'story', title, text, tags[], x, y}`. Link `{id, from, to, type: 'internal'|'temporal', tag}`. Temporal links point from the earlier event to the later one. The canvas_1→2→3 versions are a `version` counter that goes up on every content edit; moving a block does not change the version. Earlier canvas versions are not stored, because no step compares or reverts them.
- **Link rules (my interpretation of "vertical/horizontal"):** internal links connect worldbuilding↔storyline or worldbuilding↔worldbuilding. Temporal links connect storyline→storyline only. Duplicate links and temporal cycles are rejected.
- **trope_database:** 62 science-fiction tropes I wrote myself (`data/tropes.json`, `{id, name, category, description}`), shown as a filterable table in a modal.
- **Element categories:** Technology, Society, Environment, Species, Politics, Economy, Culture, Physics. They are used for block tags, for generator settings, and for the trope categories.
- **Relationship tags:** free text with suggestions. Internal: governed by, enabled by, constrained by, affected by, part of, conflicts with. Temporal: causes, leads to, foreshadows, reveals, resolves, contrasts with.
- **combination/transformation settings:** `{categories[], requirements}`. Categories are enforced where the output is produced: the JSON-schema `enum` only allows the chosen categories, and server-side validation drops items outside them. Settings are also passed to the extract steps, because the design keeps them in the same state.
- **seed_trope:** the trope with the highest similarity to the block's title, text, and tags. The next 7 matches are offered as alternatives ("modify the seed idea").
- **additive_trope ("moderately similar"):** the remaining tropes are ranked by similarity to the seed. The candidate band runs from the 15th to the 50th percentile of that ranking. Tropes in the requested element categories are moved to the front of the band. The first candidate is the default, and the rest can be picked from a dropdown ("choose another additive trope").
- **trope_attributes:** `{seed: {name, attributes[]}, additive: {name, attributes[]}}`, 4–6 attributes each.
- **Inspirations:** combination items are `{title, category, description, combines}`; transformation items are `{title, category, description, change}`. Each request asks for 4.
- **implicit_constraints / constraint_changes:** string lists. Constraints start with "It is assumed that…"; changes start with "Break:" or "Extend:".
- **storyline_settings:** `{focus: ['internal','temporal'] (the "consistency tags"), requirements, count 1–5 (default 3)}`. The focus tags decide which scores must reach the threshold.
- **consistency_frame:** `{target, worldbuilding[], preceding[], following[]}`. Worldbuilding = world blocks internally linked to the target, plus world blocks linked to those (depth 2). Preceding = every story block reachable backwards along temporal links, in chronological order. Following = every story block reachable forwards, nearest first. Relationship tags travel along with the blocks.
- **consistency_assessment:** per candidate `{internal, internalJustification, temporal, temporalJustification}`, integers clamped to 1–7. The assessment must cover every candidate, otherwise it is retried once.
- **Loop (tool execute):** candidates that pass are kept. Only the missing number is regenerated, and the prompt is built from frame + settings alone, exactly as in the design state; rejected candidates are not fed back. The loop stops after at most 4 rounds, and the UI says so if too few candidates passed. "Below 5" is read as: any focused score < 5.
- Model calls retry once on invalid or empty output.

## Model prompts (summarised; full text in `server/novelty.js`, `server/storyline.js`)
- Shared model_1 system prompt: a science-fiction worldbuilding assistant; be concrete and avoid clichés; reply in JSON only.
- extract attributes: the defining mechanisms, settings, social consequences, and tensions of each trope, favouring the target categories.
- combination generate: each inspiration must *merge* at least one attribute from each trope, not just list them side by side.
- transformation extract → expand → generate: unstated assumptions → one break/extend per assumption → surprising but coherent ideas that work out the consequences of the change.
- storyline generate: follow the preceding events, set up the following ones, respect all worldbuilding.
- model_2 evaluate: judge consistency only, with anchored scale points (1 contradicts, 4 loosely compatible, 7 fully consistent), and a justification for each score.

## Layout, styling, interaction
- Full-height layout. The canvas is on the left with a dotted grid and can be panned by dragging the background. A 420px side panel on the right holds the block/link inspector on top and three tabs below: Combination, Transformation, Storyline.
- Worldbuilding blocks are purple with a top stripe and sit in a top row by default. Storyline blocks are teal with a left stripe and sit in a lower row. Internal links are purple dashed vertical curves; temporal links are orange arrows.
- Links are created by dragging handles: the round bottom handle makes an internal link, the square right handle (storyline blocks only) makes a temporal link. Valid drop targets are highlighted. Labels on links converging on one block are anchored away from each other.
- Clicking a worldbuilding block sets the novelty target. Clicking a storyline block sets the storyline target and opens the Storyline tab.
- Each step shows progress (○ waiting, ◌ running, ✓ done, ✕ failed). The storyline loop streams NDJSON status and round events. Each regeneration starts a new collapsible round, and earlier rounds stay listed.
- Using results is my addition, framed as process 1 actions. *Add to canvas* creates a worldbuilding block at the end of the top row (human expand). *Use in block* replaces the storyline block's text (human modify). *Add as new block* places a storyline block below the target, which the writer then links.
- The canvas persists in `localStorage`, with JSON Export/Import and an "Example" canvas (a tidally-locked-moon colony I wrote myself). Generator rounds are not persisted.
- No zoom or undo.

## Verification
- `npm test`: 10 tests cover trope matching, the additive band, frame extraction, link rules, category enforcement, assessment validation, the regenerate-below-5 loop, the max-rounds stop, and the provider seam. All pass.
- End-to-end with the real CLI: all four processes ran through the HTTP API and through the browser UI (headless Chromium). Combination took about 26 s, transformation about 35 s, and the storyline loop about 25 s per round.

## Did the design remind me of a published system?
Not of a specific system I can name with confidence. The design's naming — a "Novelty Generator" with combination and transformation modes, plus a "Consistency Generator" with internal/temporal consistency on a canvas — suggests a recent HCI paper on LLM-supported science-fiction ideation. I do not recall its title, authors, or interface, so nothing in the layout or interaction comes from it.

What did come from prior knowledge rather than from the design:
- **Boden's combinational vs. transformational creativity.** The two mode names evoke Boden's framework, where transformational creativity changes the constraints of a conceptual space. That is why the transformation prompts phrase constraints as "It is assumed that…" and changes as "Break:/Extend:". The design already said "break or extend", so the influence is only on wording.
- **"Moderately similar" as a band, not a single value.** This comes from general conceptual-blending and analogy-distance ideas: too close is not novel, too far is not coherent. The specific 15–50th percentile band is my own guess.
- **The trope database** is modelled loosely on TV-Tropes-style entries (named trope + short description), written from general genre knowledge. It is not copied from any source.
