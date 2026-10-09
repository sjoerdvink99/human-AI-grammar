# NOTES — decisions the design did not determine

The design (`design.json`) gives only nine grammar expressions with anonymous identifiers (`r1` … `r25`).
It has no name beyond "System X", no goal, no descriptions, no representation descriptions, no references, and no images.
Everything below was chosen by me.

## Overall interpretation
- **Domain:** a topic-to-idea-map brainstorming tool. `r1` is a topic, `r4` is an idea graph rooted at that topic, and the
  `r3*` records are first-level idea nodes. This is the biggest decision. The grammar only says "an instruction in
  language becomes a collection of records via a model, composed into a graph." That could equally be a knowledge graph,
  a concept map, a task plan, or a story graph.
- **Root node:** the topic itself becomes the root node. Process 4 has no `r1` in its state, so its prompt gets the topic through the root.
- **Graph shape:** a tree of "branch" edges plus optional cross-links (dashed orange) that the "connect" strategy creates,
  so the result is a true graph and not only a tree.

## Representations (inferred contents)
| id | choice |
|---|---|
| r2, r6, r12 | composed prompt text. They are returned to the UI and shown under "Last composed model prompt" |
| r3 | `{title, description, kind}`. 3–10 items validated, and the prompt asks for 6 |
| r5 | expansion strategy: broaden / deepen / challenge / connect |
| r7 | one expansion record: `add` (parentId, title, description, kind, relation) or `link` (sourceId, targetId, relation), plus a rationale |
| r8 | node kind: idea / question / example / counterpoint / note |
| r9 | `{kind, title, description, parentId}`. Parent defaults to the selected node, otherwise the root |
| r10, r14, r21, r24 | `{nodeIds: string[]}`. Single-node operations use the first id |
| r11 | number of children, 1–8, default 3 |
| r13 | `{parentId, children: IdeaRecord[]}`. The schema enforces exactly the requested count |
| r15 | relation: elaborates / supports / contradicts / example-of / related-to. "contradicts" makes a counterpoint node and "example-of" makes an example node |
| r16 | `{title, description}` written by the human |
| r17* | two 16-dimensional vectors in [0,1] over 16 named dimensions that model_2 defines in the same call |
| r18 | cosine similarity of the two vectors, clamped to [0,1], shown as "relevance %". It is stored on the node and as the edge weight |
| r19 | PNG / JPG / SVG |
| r20, r23 | data-URL image in a preview dialog with a download link. Selection export (r23) is always PNG, because process 7 has no format step |
| r22 | the subgraph induced by the selected ids |
| r25 | note `{title, kind, description, parentTitle, neighbors[], text, updatedAt}` copied from the node |

## Processes and interaction details
- **Process 5, model_2:** no embedding API was available, and the brief required every model step to use the Claude CLI.
  So model_2 is a separately configured Claude call (its own system prompt and an optional `MODEL_2` env var). It
  "translates" both texts into vectors on shared, named dimensions that it invents per call. The vectors are only
  comparable inside one call, which is why both texts go in the same call. This is a stand-in for a real embedding model,
  and `callModel()` is the place to swap one in.
- **Process 5 compares** the new idea with the selected node only, not with all nodes.
- **No human review** before model output is committed. The design goes from `model generate` straight to `tool modify`.
  Invalid output is rejected instead (zod validation, unknown or duplicate link ids, duplicate titles) and shown in an error bar.
- **Loops (processes 2–5):** each panel stays open and can be used again. Process 2 labels its button "Expand again" and keeps a log of earlier `r7` rounds with their rationales.
- **Process 9 does not write back** to the graph, because the design ends at `r25_2` alone. Notes are copies that link back with "show on map".
- **Process 1 run again** ("Regenerate map") replaces the map after a confirm dialog.
- **Selection:** click selects one node, shift/ctrl/cmd-click or shift-drag adds more, and clicking the background clears.
  A "Select branch" helper selects a node and all its descendants for process 7.
- **Not added because the design has no such steps:** deleting nodes, editing nodes in the graph, and undo.

## Model prompts
- model_1 system prompt: an idea-mapping assistant with concise ideas (at most 8-word titles, 1–2 sentence descriptions).
- Initial prompt: 6 distinct first-level branches covering several angles, with at least one question.
- Expand prompt: topic, an indented outline of the map with node ids, and the strategy with strategy-specific instructions. The model makes exactly one change.
- Children prompt: map outline, the selected node, its existing children ("do not repeat"), and exactly N children.
- model_2 system prompt: a "semantic encoder". The prompt asks for 16 named dimensions and two vectors.
- All calls use `--json-schema` structured output and `--tools ""`, and run in the OS temp directory so no project context loads.

## Stack, layout, styling
- Vite + React 18 + TypeScript, Express backend run with `tsx`, Cytoscape.js (breadthfirst layout) + `cytoscape-svg`,
  zod, vitest. Persistence is `localStorage`; the server is stateless.
- Three columns: left has topic, expand, manual add, export, and prompt peek. Centre has the graph. Right has selection actions and notes.
- Node colour shows kind (legend in the top bar). Nodes written by the human have dashed borders. Selected nodes are amber.
  Neutral grey and white UI with a blue accent.
- Loading state is a spinner pill in the top bar, and all action buttons are disabled while a model call runs. There is no streaming, because the CLI's JSON output is not incremental.
- `window.__ideaMapCy` exposes the Cytoscape instance as a test and debug hook.

## Verification
- `npm run typecheck`, `npm test` (9 unit tests of the deterministic tools and prompt composers), and `npm run build` all pass.
- I ran a Playwright script with the real Claude CLI through processes 1→2→3→4→5→7→8→9→6 (SVG and PNG). Every
  transformation was reachable and there were no console errors. Screenshots are in `docs/`.

## Did the design remind me of a published system?
Not strongly. The anonymised structure matches a family of LLM-assisted **mind-mapping / idea-graph tools**:
a prompt gives a model-generated set of nodes composed into a graph, which then grows through node-level
"generate N children" and global "expand" operations, with export and extraction. That family includes research
prototypes for graph-based brainstorming and sensemaking with LLMs, and commercial AI mind-map features. I did not
recognise a specific paper with confidence, and I did not look anything up.
Choices that came from that general familiarity rather than from the design:
- reading the domain as **brainstorming / mind mapping** at all, with the topic as root node;
- the node **kinds** (idea, question, example, counterpoint) and the expansion **strategies** (broaden, deepen, challenge, connect);
- reading the numeric selection instruction (`r11`) as "how many children to generate";
- reading process 5's `model_2 translate → numeric* → tool evaluate` as embedding plus **cosine similarity / relevance scoring**
  of a human-added node. This reading of "translate to vectors, then evaluate numerically" is a common pattern, not tied to one system;
- reading processes 6 and 7 as image **export** of the whole map or a selected branch, and processes 8 and 9 as pulling a node into an editable **notes** area.
