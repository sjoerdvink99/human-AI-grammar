# NOTES — decisions the design did not determine

## Stack and infrastructure
- **Stack**: Vite + React 19 + TypeScript frontend; Express backend run with `tsx`. Vitest for tests.
- **Libraries**: `d3-force` for the graph layout only (rendering is hand-written SVG). No UI kit, no state library (React state in `App.tsx`).
- **Model provider**: Claude Code CLI via `callModel()` (`server/llm.ts`), `--append-system-prompt` for the per-role instructions, prompt piped on stdin, the `result` field of the JSON envelope parsed; JSON pulled out of the reply text (tolerates code fences). 3-minute timeout. Optional `CLAUDE_MODEL`/`CLAUDE_BIN`.
- **Where tools run**: tool_1 and tool_2 are deterministic and run in the browser (`shared/`); only model_1 and model_2 run on the server.
- **Persistence**: `localStorage` autosave of `{transcript, candidateEntities, candidateRelations, knowledgeGraph}`, plus JSON export/import of the project and JSON export of process-5 results.
- **Undo**: a 50-step undo stack for knowledge-graph changes (not in the design; added as a safety net for edits, it does not add a grammar step).

## Data formats
- `candidate_entities`: `{id (slug), label, sentences[]}`; sentence indices are computed in code at extraction time so process 2 can find co-occurrence without re-reading the transcript (process 2's state has no transcript).
- `candidate_relations`: undirected list of `{source, target}` candidate-id pairs (model_1 does not type them).
- `knowledge_graph`: `{nodes: {id,label,sentences}[], edges: {id,source,target,relation}[]}`; edges are directed head → tail.
- Sentence splitting: regex on `. ! ?` and newlines. Concept matching: whole-phrase, case-insensitive, optional plural `s/es`.
- **Relation class set** (design gave none): `is_a`, `part_of`, `example_of`, `has_property`, `used_for`, `causes`, `prerequisite_of`, `contrasts_with`.
- **Class → learning pattern**: superordinate = is_a, part_of; derivative = example_of, has_property, used_for; correlative = causes, prerequisite_of, contrasts_with.
- **Path → pattern rule** (tool_2 select): a traversal path is two relations sharing exactly one concept (the pivot). Converging on the same tail → combinatorial; both superordinate → superordinate; any correlative → correlative; otherwise derivative.

## Model prompts and validation
- **model_1 extract**: one prompt asking for 15–60 domain concepts copied verbatim from the transcript and up to 80 related pairs, returned as `{"entities": [...], "relations": [[head, tail], ...]}`. Transcript truncated to 20,000 characters. Validation: entity must occur in the transcript (enforces "extracted from the transcript"), deduplicated by slug, ≤60 chars; relations kept only between validated entities, deduplicated.
- **model_2 assign**: the "p-tuned classifier" is emulated by a prompt listing the 8 classes with definitions, the head/tail, and up to 6 transcript sentences mentioning them (both first). Output `{"classes":[{relation,score}]}`. Validation: only classes from the fixed set, distinct, scores clamped to [0,1], padded to exactly 3.
- Classification starts automatically when the entity pair is formed and re-runs when the direction is swapped; stale replies are ignored.

## tool_2 generation (templates)
- Single prompts: per triplet three variants eliciting the tail, the head, or the relation (fixed English templates per class, see `shared/tool2.ts`).
- Prompt preview (process 3): the "elicit tail" variant of the new triplet.
- Dyads: for each path in both directions; first question elicits the pivot, second question provides the pivot and elicits the far concept, so the first answer feeds the second.
- Scaffolding prompts: 4 turns — pattern-specific opener, the dyad's two questions, a pattern-specific synthesis question; plus a "relational" variant per path that provides the concepts and elicits the relations. Each turn lists provided and elicited elements. Duplicates removed.
- Only paths of length 2 are used; a graph with fewer than two relations sharing a concept yields no prompts (the UI says so).

## Layout and interaction
- Three columns: transcript (left), force-directed graph (centre), process panel (right); process 5 replaces the graph with a wide results grid.
- Header tabs "1 Initialize … 5 Generate" as the modes for the five processes; tabs 2–5 are enabled once the graph exists. After "Create knowledge graph" the app moves to tab 2; "Done annotating entities" moves to tab 3.
- Process 1: transcript is an editable textarea until extraction, with a "Load sample" link (a photosynthesis lecture I wrote). After extraction, candidates are dotted-underlined; the designer clicks them or selects any phrase with the mouse (≤60 chars). Exactly 5 required (fewer if fewer candidates). "Edit transcript / re-extract" returns to editing.
- Process 2: suggestions listed with the co-occurring annotated concepts and a shared-sentence count, and highlighted (dashed yellow) in the transcript; clicking either adds the concept.
- Process 3: click a node (graph or transcript) → related nodes get dashed yellow rings and a list with reasons ("extracted relation", "N shared sentences"; extracted relation weighs 3). Clicking a list item or any other node forms the pair; a dashed arrow shows the pending edge. Top-3 classes appear as buttons with probability bars; an "Other" menu offers the remaining classes. Preview shows the statement plus Q/A. "Confirm relation" commits; "Cancel"/background click resets.
- Process 4: click node / edge / transcript concept. Nodes: rename (keeps sentence anchors), remove (with its relations). Edges: change class, reverse, remove.
- Process 5: "Generate scaffolding prompts" button (re-run as "Regenerate from current graph"); tabs for scaffolding prompts / dyads / single prompts / traversal paths; filter pills per learning pattern; JSON export.
- Styling: plain CSS, light theme, blue accent; relation classes colour-coded; pattern pills colour-coded.

## Verification
- `npm run typecheck`, `npm test` (7 tests), `npm run build` pass.
- Both model endpoints were exercised against the real CLI on the sample (35 entities / 56 relations extracted; `thylakoid → chloroplast` classified `part_of 0.88`).
- A headless-browser walkthrough exercised every step: extract → highlight 5 → compose (5 nodes) → 26 suggestions, 2 added → 3 relations via related list, model_2 classes, preview, confirm → revise edge class and rename node → generate (3 paths → 9 singles → 6 dyads → 9 scaffolds). All transformations are reachable.

## Did the design remind me of a published system?
Partly. The vocabulary of **superordinate, correlative, derivative, and combinatorial learning** is Ausubel's assimilation / meaningful-learning theory, and I used that knowledge to decide which relation classes feed which pattern (subsumption under a broader concept = superordinate, examples/properties = derivative, causal/contrast/prerequisite = correlative, combining two concepts = combinatorial) and to word the openers and synthesis questions. The overall setup — a knowledge-graph annotation tool for lecture transcripts with a p-tuned relation classifier and knowledge-graph-driven multi-turn scaffolding prompts — feels like a specific HCI/learning-at-scale paper I may have seen, but I cannot confidently name it, and I did not consult it. Choices not taken from the design (the 8-class relation set, the path rule, the dyad "elicit the pivot first" structure, the 4-turn scaffold shape, all templates and the layout) are my own and not recalled from that system.
