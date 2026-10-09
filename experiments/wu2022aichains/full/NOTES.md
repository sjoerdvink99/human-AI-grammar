# NOTES — decisions the design did not determine

The design gave 9 processes, a goal, and a description. It had **no** representation descriptions, references, or images, so every item below is my choice.

## Architecture and libraries
- **Stack**: Vite + React 18 + TypeScript frontend, Express backend run with `tsx`. `concurrently` for dev, `vitest` for tests, `vega`/`vega-lite`/`vega-embed` for Vega-Lite previews. No UI library, no graph library (the chain diagram is hand-drawn SVG), no state library (React state plus a ref in `useChain`).
- **Model provider**: one function, `callModel(prompt, {system})` in `server/model.ts`. It spawns `claude -p --output-format json --model $MODEL --no-session-persistence --tools "" --system-prompt <op guide>` with `CLAUDECODE` removed from the environment, writes the prompt to stdin, reads `.result`, and times out after 180 s. Default model alias is `sonnet`.
- **One generic endpoint**, `POST /api/step`, takes `{op, prompt template, inputs, outputKind, eachOver?, subsetOf?, labels?}`. The server fills the template and calls the model. Every step in every process, including the assistant, goes through it.
- **Persistence**: `localStorage`, one entry per chain. "Reset" restores the preset. No database and no server-side state.

## Data model (how the representations became state)
- A **chain** (`review_chain`, a graph) is `{layers[], steps[]}`. Edges are implied by `step.inputs` and `step.output`. The other processes (flashcards, metaphors, Vega-Lite) reuse the same structure as their own preset chains, even though only `review_chain` appears in the design as a graph.
- A **data layer** has one of three kinds: `text`, `list` (for every `language*` collection), or `code` (for `formal`). Each also has a role (artifact, instruction, or evaluation) that sets its colour.
- **Versioning**: every write appends a version that records its source (preset, human, or model) and the prompt version that produced it. You can make any version current again (revert), and a compare view shows two versions side by side with changed items highlighted. `suggestions_2`, `friendly_review_2`, and `vegalite_spec_2` are therefore later versions of the same layer.
- **`prompted_suggestions_1` / `review_from_prompt_1`** (process 3) are not separate layers. They are new versions of `suggestions` / `friendly_review`, each tagged with the prompt version that produced it. I chose this so that one chain can carry processes 1–3 together, as the connections require.
- **Step prompts** are templates with `{{layer_id}}` placeholders. List layers are rendered into prompts as numbered lines. Prompts are versioned (`ideation_prompt_1 → _2`).
- **Per-item mapping** (`eachOver`): a step can call the model once per item of a list input; other list inputs of the same length are aligned by index. I use this for "a suggestion for each problem", "examples for each topic", "translate each sentence", and "a metaphor for each trait". When the per-item output is itself a list, the results are flattened into one list.
- **Staleness**: when a layer or prompt changes, the layers that depend on it are marked "stale". They are not re-run automatically; you trigger re-runs ("Run downstream", "Run from here", "Run chain").
- **In-place steps**: a step whose output is also one of its inputs (Vega-Lite `modify`) runs last and adds a new version of that layer. The diagram draws it as a dashed back edge.

## Output validation (generative steps)
- `list` outputs must be a JSON array; if that fails, the server falls back to one item per line with bullets stripped.
- `json` outputs (the rewritten Vega-Lite spec) must parse as a JSON object, or the step fails.
- `subset` (process 7 "extract relevant rules"): the model returns **indices** into the given rules, so the result cannot contain invented rules.
- `label` (processes 8/9 `assign`): the output must be one of `shorthand` / `phrase`.
- Each call is retried once if validation fails; after that the step shows the error inline.
- A step will not run if any of its input layers is empty.

## Model prompts
- System prompt per operation (`OP_GUIDE` in `server/ops.ts`). For example, extract: "do not invent anything"; modify: "change only what is needed". Each prompt also ends with a format line for its output kind (`FORMAT`).
- Task prompts are in `src/chain/presets.ts`:
  - Peer review: extract problems as short phrases; one actionable one-sentence suggestion per problem; one friendly paragraph addressed to "you" that covers every problem and suggestion and starts with something positive.
  - Flashcards: 5 situations → 2 English sentences per situation → a polite French translation of each sentence.
  - Metaphors: 3 traits → one "X is …" metaphor per trait.
  - Vega-Lite: describe the chart → select relevant rules → one verdict line per rule ("Rule N — OK / VIOLATED: repair") → rewrite the spec with data unchanged.
  - Assistant: classify as SHORTHAND vs PHRASE; 4 expansions; 4 completions.
- Default prompts for steps added in the chain editor come from an op verb plus the input placeholders (`defaultPrompt` in `edit.ts`). They follow connection changes until a human edits them. After that, missing input placeholders are appended instead of rewriting the prompt.

## Example content (invented)
- Feedback paragraph about a presenter named "Alex", the city "Paris", the concept "time", and the shorthand "mtg w/ prof tmrw 3pm re thesis drft".
- A deliberately broken Vega-Lite spec (line mark over a categorical x axis, swapped quantitative/nominal types, rainbow colour scheme, no title) and a list of 9 visualization rules. Some rules are deliberately irrelevant to it (pie, map) so that the extraction step has something to filter out.

## Layout and interaction
- Top tabs, one per mode: Peer review, Travel flashcards, Metaphors (tutorial), Vega-Lite debugger, Shorthand assistant. Processes 1–4 share the Peer review tab.
- Chain tab layout:
  - Title bar with Edit chain / Reset / Run chain (Stop while running).
  - Chain diagram below it, with columns by dependency depth. Layers are rectangles and steps are pills. A step's outline shows its status (running pulse, done, error).
  - An optional result panel.
  - A vertical "flow" of cards: source layers, then for each step its card (operation badge, inputs → output, prompt) followed by the card of the layer it produces.
- Clicking a node outside edit mode scrolls to its card.
- **Edit mode (process 4)**: you add a step (operation, name, output layer name and kind; it reads the selected layer, if one is selected) or a data layer. Select a step, then click layers to toggle them as inputs; shift-click sets the output. The inspector also has input checkboxes, an output dropdown, and a "for each item of" dropdown. You can remove steps and layers; removing a layer also removes the step that produced it. The layout is recomputed automatically.
- List editing: inline textareas with reorder (↑), remove (✕), and "+ Add item". Saving creates a new version.
- Prompt editing: "Save as vN" or "Save & run from here".
- Flashcards are click-to-flip cards (EN ↔ FR). Metaphors appear as a trait/metaphor table. Vega-Lite shows the original and current charts side by side, with JSON syntax highlighting in the spec layer.
- **Assistant (processes 8/9)**: a text box with an Assist button (⌘↵) shows progress first for "labelling" and then for "expanding" or "completing", followed by the candidates as buttons plus a label badge and Regenerate.
  - Choosing an expansion puts it back in the editable text box, which closes the loop. You can add more shorthand and press Assist again.
  - Choosing a completion shows it as the final sentence with a Copy button.
  - A "Rounds" history keeps every earlier round.
  - The loop's stopping rule ("until the text can be treated as a phrase") is left to the model's label: once the text is labelled `phrase`, the completion branch runs.

## Verification performed
- `npm run typecheck` and `npm run build` pass, and `npm test` passes (12 unit tests).
- `npm run smoke` ran all four chains and both assistant branches against the real CLI.
- A headless browser walkthrough exercised:
  - process 1 (Run chain)
  - process 2 (edit suggestions → v2 → run downstream → friendly_review v2)
  - process 3 (edit ideation prompt → save & run from here)
  - process 4 (add an evaluate step in the editor)
  - processes 5 and 7 (run, flip a card, before/after charts)
  - processes 8→9 (shorthand → pick → add text → phrase → completions)
- Process 6 was exercised through the smoke script. No console errors appeared.

## Did the design remind me of a published system?
Yes. The design strongly resembles **AI Chains** (Wu, Terry & Cai, "AI Chains: Transparent and Controllable Human-AI Interaction by Chaining Large Language Model Prompts", CHI 2022) and its chain-view / step-view interface. The peer-feedback rewriting task, the flashcard task, the metaphor tutorial, and the two case studies (a Vega-Lite debugger and an assistive-text/shorthand tool) are, as far as I recall, the examples from that paper and its follow-ups (e.g. PromptChainer). I did not consult the paper or any code; the following choices came from my memory of it rather than from the design:
- **Example content**: the specific peer feedback about a presenter named "Alex" (too much text on slides, meandering structure, no audience engagement) is my recollection of the paper's running example. "Paris" as the flashcard city, the metaphor concept, and the rule list are my own.
- **Separate chain view and step view, and the "data layer" terminology**. The design mentions "data layers" and a "visual chain editor", but showing both a node-link chain view and a stacked step view comes from my memory of the paper's UI.
- **Showing each step's prompt next to its output**, and treating steps as primitive operations with op badges (the paper has a set of primitive operations such as classification, factoring, ideation, rewriting, and info extraction). I used the grammar's operation names (extract/generate/compose/…), not the paper's.
- **One suggestion per problem via per-item mapping**, and composing problems + suggestions in a final step. The design implies this; my familiarity with the paper's chain shape made me confident about it.
- **Assistant case study**: classifying text as shorthand vs. phrase before branching follows the design. The specific shorthand example and the "expand, then keep typing, then complete" flow are my interpretation, possibly coloured by my memory.

Everything else — the versioning and compare UI, stale marking, index-based rule extraction, JSON validation and retry, the edit-mode inspector, auto-layout, flashcard flipping, and before/after Vega-Lite rendering — is my own choice and was not taken from the paper.
