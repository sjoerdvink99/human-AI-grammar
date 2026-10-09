# NOTES — decisions the design did not determine

The design gives only five structural expressions. It has no goal, description, process descriptions,
representation descriptions, references or images, and every identifier is opaque (`r1`…`r18`).
So almost everything about *what* the system is for had to be decided by me. The list below is complete
as far as I can tell.

## 1. Domain / meaning of every representation

| id | design type | what I decided it is |
| --- | --- | --- |
| r1 | artifact language | a source document pasted by the user |
| r2* | artifact language* | key concepts (short noun phrases, 1–4 words, at most 6 words after validation), most central first |
| r3 | artifact graph | a "reference" concept graph extracted by the model: nodes = r2, typed directed edges |
| r4* | selection language* | concepts the user ticks to seed the map (the first 6 are pre-ticked) |
| r5 | artifact graph | the user's own concept map: the main artifact |
| r6* | selection language* | concepts from r2 not yet in r5, ranked |
| r7 | selection language | the one suggestion clicked |
| r8 | selection graph | a node of r5 to link from |
| r9* | selection graph* | candidate link targets (source→target pairs) |
| r10 | selection graph | the chosen pair |
| r11* | label categorical* | 1–3 relation labels suggested by the model |
| r12 | label categorical | the relation the user assigns |
| r13 | artifact language | a proposition sentence ("A causes B.") stored on the edge |
| r14 | selection graph | a node or edge selected for editing |
| r15* | selection graph* | directed chains of edges covering r5 |
| r16* | artifact language* | one sentence per edge per chain |
| r17* | artifact language* | paragraphs |
| r18* | artifact language* | sections (one per connected component), with a heading |

- **Overall application:** a concept-map builder for reading or writing about a text.
- **Fixed categorical set** (for r11/r12 and edges): is a, part of, causes, leads to, requires, enables,
  contrasts with, example of, characterized by, related to. The model's outputs are checked against it on
  the server, and anything outside the set is dropped.

## 2. Operations: algorithms and prompts

- **model_1 extract:** one call returns concepts and relations. It uses a JSON Schema in which the relation is an enum.
  The system prompt asks for 8–25 concepts grounded in the text, most central first, and asks that relations use only the fixed set and read correctly in their direction.
  `validateExtract` removes duplicates (case-insensitive), concepts that are too long, edges to unknown concepts, self-loops, repeated pairs and unknown relations, and it fails if no concepts are left.
- **model_2 assign:** the prompt contains r1, the source and target labels, and the r3 relation between them if one exists (as a hint).
  It returns 1–3 labels plus a one-sentence rationale, which is shown to the user. If the model returns no valid label, the step falls back to "related to".
  The step runs automatically as soon as r10 is chosen. "Regenerate" re-runs it.
- **model_1 / model_2 distinction:** they are two separate prompts and schemas. Both use the same CLI and the same default model.
- **tool_1 compose:** builds the subgraph of r3 that contains only the selected concepts and the edges between them.
- **tool_1 match (process 2):** finds the r2 concepts that are not in r5 (case-insensitive) and ranks them by how many words they share with map labels, then by extraction order.
  I deliberately did **not** use r3 here, because r3 is not in process 2's state.
- **tool_1 match (process 3):** ranks candidate targets with a score: +10 if the pair is adjacent in r3, +2 for each sentence of r1 that mentions both, and +1 if the target is already in the map.
  Pairs that are already linked are excluded, as are r3-only concepts with a score of 0. A target that is not yet in the map is added to the map when the link is committed.
- **tool_1 modify:** `addConcept` ignores duplicates. `addLink` creates the target node if needed.
- **tool_2 generate (r13):** fills a fixed English template for each relation. There is no model call because the design says `tool`.
- **tool_2 select (r15):** takes connected components in order of size. Within each component it starts at the node with the highest (out − in) degree and follows unused outgoing edges greedily, so every edge is covered exactly once.
- **tool_2 generate (r16):** uses the edge's stored proposition if there is one, otherwise the template.
- **tool_2 compose (r17):** chains that start at the same subject are merged into one paragraph. Within a chain the joining word is "In turn,". Between chains it is "Also," and then "Moreover,".
- **tool_2 compose (r18):** one section per connected component. The heading is the start concept of the component's first chain. The result can be exported as Markdown via the clipboard.
- **human modify (process 4):** rename, delete a concept (which also deletes its edges), change an edge's relation, edit or clear the proposition text, reverse an edge (which clears its proposition), and delete an edge.
  Changing an edge's relation does **not** regenerate its proposition, because process 4 has no tool_2 step. When the text is cleared, process 5 falls back to the template.

## 3. Triggers and flow

- Process 1 starts with the "Extract concepts" button. It can be re-run ("Re-extract"), which reflects the connection 3 → 1 through r1.
  "Build map" asks for confirmation before it replaces an existing r5.
- Process 2's suggestion list is always visible and is recomputed whenever r5 changes. Clicking a suggestion adds it.
- Processes 3 and 4 are two modes of the map ("Link" / "Edit"), switched with a segmented toggle. Keeping them separate means r8 and r14 stay distinct selections.
- In process 3, the user can pick r10 from the list, by clicking a highlighted (dashed) node in the map, or by clicking one in the reference graph.
- Process 5 starts with "Generate text from map" and opens as a panel over the map. It does not update live: there is a "Regenerate from current map" button instead.
  It has tabs for each stage (Paths r15 / Sentences r16 / Paragraphs r17 / Sections r18), so every intermediate collection can be seen.
- Loops are implicit: each process can be repeated any number of times. Earlier versions of r5 are not kept, because no step compares or reverts them. There is no undo.

## 4. Layout and styling

- Three columns. Left (300px): document, concepts, suggestions. Centre: the user's map. Right (360px): the reference graph (top 42%) and the Link or Edit panel.
  r3 and r5 are visible together, as process 3's state requires.
- Visual style: a neutral grey/white system UI. The accent is blue (#3e63dd) for the user's map and purple for the reference graph. Candidates are amber and dashed.
  Nodes are rounded rectangles with labels, and edges have arrows with relation labels.
- A "Use sample text" button fills in a photosynthesis paragraph. A "Reset" button clears the workspace.
- Loading text and error/retry messages are shown for both model calls.

## 5. Stack, data formats, persistence

- Node 20, Express 5 + tsx on the backend. React 19 + Vite on the frontend. Cytoscape.js (cose layout) for both graphs. Vitest for tests. TypeScript strict mode.
- Graph format: `{nodes:[{id,label}], edges:[{id,source,target,relation,proposition?}]}`. Node ids are slugs of the labels.
- Deterministic tools live in `src/shared/` and run in the browser. Only the model steps go to the server.
- Persistence: localStorage (r1, r2, r3, r5). Transient selections are not saved.
- Provider: `callModel()` in `server/model.ts` spawns `claude -p --output-format json --tools "" --system-prompt … --json-schema …`.
  It removes `CLAUDECODE` from the environment, sends the prompt on stdin, runs from the OS temp directory, and has a 180 s timeout.
  It reads `structured_output` and falls back to parsing `result` loosely.

## 6. Verification

- `npm run typecheck` and `npm run build` pass. `npm test` passes 6 tests covering every tool step and the validation of extract output.
- Both endpoints were checked against the real CLI. A headless-browser walkthrough of the built app reached every transformation of processes 1–5 (extract → tick → build → add suggestion → select node → candidates → model labels → assign → proposition → add link → edit mode select and rename → generate text) with no page errors.

## 7. Did the design remind me of a published system?

Not of one specific system with confidence. The structure looked generally like LLM-assisted **concept-mapping / knowledge-graph-from-text** tools.
These are tools where a model extracts concepts and relations from a text, the user builds a map, linking phrases come from a fixed or suggested set, and propositions are realised as sentences. That family covers several research prototypes for concept-map construction in education and for "graph → text" writing support.
I did not identify a single paper, and I did not look anything up.

Choices that came from that general background knowledge rather than from the design:
- reading the graphs as **concept maps**, and r13 as a **proposition** ("concept – linking phrase – concept") stored on the link
- a fixed set of linking phrases for the categorical labels
- treating r3 as an expert or reference map next to the learner's own map r5
- linearising the map into text through paths → sentences → paragraphs → sections (the design only gives four `tool_2` steps; mapping them to these text units is my choice, influenced by graph-to-text outlining tools)

Everything else (the matching heuristics, prompts, layout, modes, persistence) was my own choice for this implementation.
