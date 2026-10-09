# NOTES — decisions the design did not determine

The design gives only expressions: no goal, no process names or descriptions, no representation descriptions, no references and no images. Everything below was my choice.

## What the system is for

- **Domain**: I read the system as **controllable data-to-text generation**. "dataset" + "input record" + "generated text" + "generated states" + "constraint graph" + "beam tree" + "controlled code" fit a generator that writes a description of one table row, segment by segment, with each segment tagged by a discrete "state". Nothing in the design names a domain.
- **What a "state" means**: a categorical label per text segment, naming the field of the input it expresses (one state per dataset column) or `other` for connecting words. The vocabulary is fixed in code and comes from the dataset's columns. Model output that uses any other label is changed to `other`.
- **constraint_graph**: a directed graph over states with `START`/`END`. An output is admissible when its collapsed state sequence (repeated states merged) is a START→END path.
- **beam_tree**: a prefix tree over the state sequences of the k generated candidates. The CLI exposes no real beam search, so the "beams" are the k candidates the model returns.
- **beam_path**: the state path from the root to a clicked tree node, used as a required prefix.
- **controlled_code**: a Python module holding the pruned automaton (`TRANSITIONS`) and the helpers `allowed_next`, `is_admissible` and a segment-level `constrained_decode` beam search.
- **field_ranges**: for each field, the set of values to try; the tool step forms every combination, capped at 12.
- **forecast_inputs**: a deterministic random sample of dataset rows (n chosen by the user, at most 12; the seed is the round number).

## Process wiring and interaction

- **Layout**: a single page with three columns. Left: the dataset table. Middle: the input record, then card 1 (generation), card 2 (example template), card 3 (exploring alternatives). Right: the constraint graph editor (4), with tabs for 5 Forecast, 6 Field ranges and 7 Export code underneath.
- **Gating** follows the design's connections. Card 3 needs a constraint graph and generated text. Tabs 5–7 appear only once a graph exists.
- **Process 1**: unconstrained generation with k=4 candidates and a "Regenerate" button. Process 1 has no graph in its state, so none is passed.
- **Process 2 selected_example**: a radio list. The options are the user's own model_2-segmented text and each generated candidate. Its state sequence is composed into the graph. If a graph already exists, the path is added to it (union) as a new version.
- **Process 3 alternatives**: the model must follow the chosen prefix but is **not** constrained by the graph, because the goal is to find new paths. Each alternative is marked "new path" or "already allowed". The chosen alternative is added into a new graph version.
- **Process 4 editing**: click two nodes to add or remove an edge, click an edge to delete it, add a missing state from a dropdown, and remove a selected node. Each edit creates a new version. The version list allows revert, and a revert also creates a new version so history is kept.
- **Process 5 loop**: "Re-forecast with current graph" after editing the graph. Every round is kept and can be picked from a dropdown, labelled with its graph version. Each round shows how many outputs follow the constraints.
- **Constraint enforcement (`~` validation)**: the graph is passed to the model in the prompt as an adjacency list. The server then checks every candidate's state sequence against the graph, the prefix and the vocabulary. If any candidate breaks a rule, the call is retried once with the problems listed. Outputs that still fail are shown with a red "violates constraints" warning instead of being hidden.
- **model_2 assign**: if the segments the model returns do not join back into the exact text the user wrote, they are realigned onto that text, and any gaps are labelled `other`.
- **Loading and errors**: a spinner and status message in the header, with errors shown there too. There is no streaming, because the CLI returns the whole answer at once.

## Data formats

- `Segment {text, state}`, `Candidate {segments, valid, problems}`, `ConstraintGraph {nodes, edges: [from,to][]}`, `BeamNode {id, state, path, candidates, children}`, `FieldRanges = Record<field, string[]>` (see `shared/types.ts`).
- Dataset: a bundled synthetic set of 60 restaurant records in E2E style (name, eatType, food, priceRange, customerRating, area, familyFriendly, near). Some optional fields are left empty. CSV upload replaces it.

## Model prompts

- One function, `callModel(system, prompt, schema)`, runs `claude -p --output-format json --model $CLAUDE_MODEL --tools "" --system-prompt … --json-schema …` with `CLAUDECODE` removed. It reads `structured_output`, and falls back to the first JSON object in `result`.
- model_1 (generator): its system prompt says it verbalises one record faithfully and explains segments and states. The user prompt contains the record (empty fields are marked "do not mention"), a request for k varied candidates ranked best first, and, when relevant, a HARD CONSTRAINT block with the adjacency list and/or the required prefix. The JSON schema uses an `enum` over the state vocabulary.
- model_2 (assigner): its system prompt says to split and label the text without rewriting it. The user prompt contains the record and the text.
- Default model alias: `sonnet`, chosen for speed. Model calls run 4 at a time for forecasts and ranges.

## Libraries and stack

- Express + TypeScript run with `tsx`; Vite + React 19 + TypeScript. No UI or graph libraries: both graphs are hand-written SVG layouts (BFS layers for the constraint graph, a tidy tree for the beam tree).
- State lives in React and in server memory. Nothing is persisted.
- Tests: `node:test` covering the deterministic tool steps.
- Styling: plain CSS with a Tableau-10-like colour per state, used the same way in text underlines, chips and graph nodes.

## Verification

- `npm run build` (tsc + vite) passes and `npm test` passes 4/4.
- Against the running server I called generate, prefix-constrained generate (process 3), assign, forecast and ranges through the API. All returned valid, state-labelled outputs that follow the constraints.
- I did not click through the UI in a browser. Every transformation is wired to a visible control as listed in README.md.

## Did the design remind me of a published system?

Yes. Taken together, the identifiers (input record → generated text with "states", writing your own example and having its states assigned, a beam tree, a constraint graph you can edit, forecasting over the dataset, field ranges, exporting "controlled code") strongly reminded me of **Collaborative Semantic Inference (CSI)** by Gehrmann, Strobelt, Krüger, Pfister and Rush (IEEE VIS 2019, "Visual Interaction with Deep Learning Models through Collaborative Semantic Inference"). Its text case study is built on the neural-template HSMM of Wiseman et al. (2018), using the E2E restaurant dataset.

Choices that came from that knowledge rather than from the design:
- Reading "states" as discrete latent segment states that line up with text segments, and the whole system as data-to-text with template-like control.
- The E2E-style restaurant dataset and its field names (name, eatType, food, priceRange, customerRating, area, familyFriendly, near).
- Treating the constraint graph as an automaton (template) over state sequences, and the beam tree as a tree of state-sequence prefixes.
- Exporting the constraint as Python code meant to plug into a constrained decoder.

What differs from the original, as far as I remember it: CSI's states are learned latent clusters, not field names, and its beam search is a real one. Here an LLM through the CLI stands in for both, so the states are field labels and the "beams" are k sampled candidates. These substitutions are mine.
