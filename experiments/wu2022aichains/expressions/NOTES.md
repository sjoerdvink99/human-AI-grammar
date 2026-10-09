# NOTES — decisions the design did not determine

The design gives nine expressions and nothing else: no goal, no description, no process descriptions, no
representation descriptions, no references, no images. Everything below is my own choice.

## Overall structure
- **One app, five tabs.** Processes 1–4 share `review_chain_1` and connect to each other, so they form one
  "Peer review" tab. Processes 8–9 share `entered_text_1`, so they form one "Text entry" tab. Processes 5, 6 and 7
  have no connections and each get their own tab (Flashcards, Metaphors, Vis debugger).
- **App name:** "System X — chain workbench", because every mode is a chain of model steps.
- **Triggers:** no process says what starts it, so each model step has its own button, and a "Run all" button
  runs the whole process in order. A button is enabled only once its input state exists. Every step's output is
  shown before you trigger the next one, and you can rerun any step (regeneration).

## Representations (contents inferred)
- **review_chain (graph):** `{nodes:[{id,op,label,prompt}],edges:[{from,to}]}`, with three nodes
  (extract → generate → compose). I read "artifact graph" carried through every review step as *the chain that
  configures the model steps*. Each node's prompt is the instruction for that model step, so editing the chain
  (process 4) changes how processes 1–3 behave. Shown as an SVG node-link diagram. Click a node to edit its label
  and prompt; saving creates `review_chain_n+1`. All versions are kept, and you can switch back to any of them.
  Each review card records which chain version produced it. The human can edit node prompts and labels but cannot
  add or remove nodes, because each node is tied to a backend operation.
- **original_feedback:** free text, prefilled with a harsh sample review of a presentation.
- **problems:** list of short neutral sentences, de-duplicated, max 10.
- **suggestions:** `{problem: index, text}` items, exactly one per problem from the model (the length is checked).
  In process 2 the human can edit, delete or add suggestions per problem. Edited items are highlighted.
- **friendly_review_n:** all versions are kept as cards, newest first, labelled `friendly_review_1`, `_2`, … so
  you can compare them (process 2 vs. process 1).
- **ideation_prompt_1:** default text "For each problem, brainstorm one creative, specific idea … phrased as an
  encouraging question." Editing that field is the `[human modify]` in process 3.
- **prompted_suggestions / review_from_prompt:** same shapes as suggestions/review. Each review_from_prompt card
  shows the prompt that produced it. Prompted suggestions are read-only, because the design has no human modify
  step for them.
- **city / concept:** single-line inputs, prefilled with "Paris" / "Machine learning".
- **interaction_types:** 3–10 short phrases (the prompt asks for 6), shown as chips.
- **english_examples:** `{type, text}`, one sentence per interaction type. **french_examples:** list aligned by
  index. The aligned pairs are shown as flip cards (English front, French back). This is where the
  "flashcards" label comes from.
- **traits:** 2–8 short phrases (the prompt asks for 5). **metaphors:** `{trait, text}`, one per trait; the prompt
  forbids naming the concept.
- **vegalite_spec:** JSON in a monospace textarea, checked as a JSON object with a mark or composition. v1 and v2
  are rendered side by side with vega-embed from the jsdelivr CDN. If the CDN is unavailable, the raw JSON is
  shown instead. The prefilled sample is a deliberately flawed bar chart (y-axis not starting at zero, nominal
  color for a quantitative field, no title).
- **visualization_constraints:** an editable list with one guideline per line, prefilled with 8 general rules.
- **relevant_constraints:** enforced in code to be a verbatim subset of visualization_constraints.
- **validation:** prose, shown in an orange "evaluation" box.
- **vegalite_spec_2:** the model returns the spec as a JSON string. The server parses and validates it before
  accepting it.
- **shorthand_type** enum: `abbreviation | acronym | keywords | initials | not_shorthand`.
  **phrase_type** enum: `question | statement | request | greeting | exclamation | other`. Both are enforced
  with the JSON-schema enum and checked again on the server.
- **expansion_options / completions:** 1–8 options shown as buttons. Completions that don't start with the
  entered text are dropped.
- **expanded_text / completed_sentence:** shown under "Result", with a history log of selections.
- **Process 8 loop:** after selecting an expansion, "Edit this text" puts it back in the entered-text field and
  focuses it. That edit is the `[human modify] → entered_text` step, and you can then run expand or complete
  again (process 9 continues from it).

## Model prompts
- One function per model operation in `lib/operations.js`, each with its own prompt and JSON schema. The shared
  system prompt is: "You are one step in a chain of language-model operations. Do exactly the single operation
  asked, and return only the requested JSON."
- In the review chain, the extract, generate and compose prompts come from the chain node, not from code.
- Process 3's generate step uses the human's ideation prompt instead of the chain's "generate" node.
  review_chain is still passed along, and the compose step still uses the chain's compose prompt.
- Every per-item step asks for exactly N items and rejects mismatched lengths with a "please regenerate" error,
  so lists stay aligned.
- Operations the design marks as non-generative (`extract`, `assign`, `translate` in process 7) use the same CLI
  call. The CLI exposes no temperature control, so the design's `~` marks only show up in the UI, where every step
  can be regenerated.

## Libraries / infrastructure
- Node built-in `http` with no npm dependencies, vanilla ES-module frontend, no build step. Tests use `node --test`
  with a stubbed provider.
- Model provider: `claude -p <prompt> --output-format json --json-schema <schema> --system-prompt <…> --tools ""
  --no-session-persistence`, started with `CLAUDECODE` removed and cwd set to the temp dir. The code reads
  `structured_output`, falling back to parsing JSON from `result`. It is swappable via `callModel` / `setModelProvider`.
- No persistence: all state lives in browser memory, and a reload resets it.

## Layout / styling
- Light neutral theme, white panels, one blue accent, orange for evaluations, green for labels and completed
  chain steps. Sticky header with tabs. Two-column grids for problems/suggestions and before/after views.
- Loading state: a spinner inside the busy button. Errors appear in a toast at the bottom.

## Additions not in the expressions
- "Use revised spec as input" in the Vis debugger copies vegalite_spec_2 into the input, so process 7 can start
  again on the fixed chart. It is a convenience restart, not a new transformation.
- Version selector and revert for review_chain, as the skill suggests when versions change.

## Did the design remind me of a published system?
Yes, strongly. The combination of a peer-review rewriting chain (extract problems → ideate suggestions → compose
a friendly paragraph) with flashcard creation, metaphor generation, visualization debugging and assisted text
entry matches the case studies of **AI Chains** (Wu, Terry & Cai, CHI 2022, "AI Chains: Transparent and
Controllable Human-AI Interaction by Chaining Large Language Model Prompts"). It also matches the related
**PromptChainer** work (Wu et al., CHI EA 2022). Peer-review rewriting was the main task in the AI Chains user
study, and the other chains were its additional case studies.

Choices that came from that memory rather than from the design:
- Reading `review_chain` as the *chain of prompts itself*, editable by the user (process 4 = editing the chain's
  steps and prompts). The design only says "artifact graph".
- The specific prompt wording for the review chain: neutral problems, one actionable suggestion per problem, then
  a friendly paragraph that opens with encouragement.
- Process 2/3 framed as "edit intermediate suggestions and recompose" and "brainstorm with your own prompt", and
  showing the chain as a node-link diagram with per-step status. This is in the spirit of the AI Chains interface,
  although my layout is my own and not a reproduction.
- Calling process 5 "flashcards", with an English/French flip-card view, and framing process 8 as shorthand
  expansion for text entry (abbreviations/acronyms) and process 9 as sentence completion. The design names cities,
  interaction types, English/French examples and shorthand types, but not the use cases.
- The flawed sample Vega-Lite chart and the list of visualization guidelines are my own examples, not recalled
  from the paper.
