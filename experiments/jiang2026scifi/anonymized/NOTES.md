# NOTES — decisions the design did not determine

The design (`design.json`, "System X") has **no goal, no description, no process names or descriptions,
no representation descriptions, no references and no images**. Identifiers are opaque (`r1`…`r17`). Only
roles, media, actors, operations, versions, collections, generativity and loops are given. Almost every
semantic decision below is therefore mine.

## 1. What the system is about

| Open question | Choice |
| --- | --- |
| Domain / purpose | A **concept-map workbench for a tabular dataset**: build a hierarchy of concepts about the data, grow it with AI suggestions, and turn concepts into computed features. Chosen because it gives a natural meaning to a graph artifact (r1) shared with a table (r2), two "suggestion" processes that loop back by a human editing the graph, and a final process with code generation → evaluation → execution. |
| r1 (artifact graph) | A **tree** of concept nodes `{id, label, description, columns[], parentId, childIds, origin}`. A tree, not a general graph, to keep editing and layout simple. |
| r1_1 / r1_2 / r1_3 | r1_1 = seed map (one root concept "What drives employee attrition?"); r1_2 = after expansion; r1_3 = after modification. They are **not** enforced phases: all processes work on the current map. Every edit commits a new version into an undo/redo history (100 versions). |
| r2 (artifact tabular) | A CSV dataset `{name, columns, rows}` loaded by the user; a synthetic 120-row employee dataset is bundled and loaded by default. r2 is never modified. |
| r3 / r13 (selection categorical) | The id of one concept node, picked by clicking it in the map. One shared selection across tabs (r3_1 in P2, r3_2 in P3, r13_1 in P4). |
| r4 (instruction record) | `{kind: children/siblings, count 1–10, note}`. |
| r9 (instruction record) | `{kind: children/siblings, count 1–10, perspective}`. |
| r14 (instruction record) | `{goal, outputType: number/category/boolean, candidates 1–5}`. |
| r5 (artifact record) | Node context: `{node, path, children, siblings}`. Same tool in P2 and P3 (r5_1, r5_2 are versions of the same kind of record). |
| r6 (artifact record) | Data evidence: up to 6 matched columns with type, distinct count, summary statistics and sample values, plus 5 sample rows. |
| r7 (artifact record) | Data facets `{facets: [{name, evidence, columns}]}`. |
| r8 / r12 (artifact record*) | Suggested concepts `{label, description, columns, rationale}`. |
| r10 / r11 (artifact language*) | Key terms / expanded related terms (string lists). |
| r15 (artifact record) | Concept spec: label, description, path, linked columns of the node *and its descendants* with profiles, child concepts. |
| r16 (artifact record*) | Code candidates `{title, approach, code}` — `code` is a JavaScript function body over one `row`. |
| r17 (evaluation record) | `{scores: [{index, validity 0–10, fidelity 0–10, comment}], bestIndex}`. |
| "human expand" vs "human modify" in P1 | expand = add child concepts ("+" handle on every node, "Add child" form); modify = rename, describe, link/unlink dataset columns, move under another parent, delete subtree. |
| "human modify" closing P2/P3 | Reviewing the suggestion list (edit label/description, keep/discard checkbox) and committing kept items into the map as children or siblings of the focus. Returning to the start state is exposed as "Suggest again" with the same request kept. |
| `tool match` (P2, second step) | Lexical matching: linked columns score +10, token overlap between the node's label/description/path/children and column names (+3 each) and sample values (+1). ID-like text columns are excluded unless linked. Falls back to the first 6 columns when nothing matches. |
| `tool extract` (P4) | Pure graph extraction plus column profiling (the tool reads r2 from app state although r2 is not in P4's state; the model never sees r2 directly — only the profiles in r15). |
| `tool execute` (P4) | Runs the **best-rated** candidate (r17.bestIndex) on every row in a `node:vm` context (50 ms per-row timeout, max 5000 rows). Success = <20 % row errors and at least one value. The values are shown as an extra highlighted first column of the table, not saved into r2. |
| P4 loop (tool acts last → check in code) | Repeat generate → evaluate → execute until execution succeeds **and** mean(validity, fidelity) of the best candidate ≥ 6, max 3 rounds. Each round regenerates from the same r15 + r14 (no feedback from earlier rounds is added, because the design's loop returns to exactly r15_1 + r14_1). All rounds are kept and can be switched between. |
| Constraints enforced in code, not only prompts | Suggestion labels that duplicate the focus, its children or siblings are dropped; suggestion count is capped; linked columns are filtered to real dataset columns; facet columns are filtered to matched columns; evaluator `bestIndex` is clamped to a valid candidate. |

## 2. Model steps and prompts

- Provider: local Claude Code CLI, `claude -p --output-format json --model <m> --system-prompt <role> --tools "" --no-session-persistence`, prompt on stdin, `CLAUDECODE` removed, cwd = OS temp dir. All behind `callModel()` in `server/llm.ts`.
- Default model alias `sonnet` (overridable globally or per role via env vars). Timeout 180 s.
- Output: JSON parsed from the `result` field (tolerates code fences / surrounding prose), validated with zod; one retry with the validation error appended.
- `model_1` system prompt: "careful data analyst helping build a concept map … and turn concepts into computable features". Used for extract (P2, P3), expand (P3), generate (P2, P3, P4).
- `model_2` system prompt: "strict, independent code reviewer … never write new code". Used only for evaluate (P4).
- Each prompt includes only the representations of the preceding state, labelled with their design ids (e.g. "Data facets (r7)"). P2-generate receives r7 + r4 only; the node context is used only server-side for de-duplication.
- Requested sizes: 3–8 facets, 3–8 key terms, 8–20 expanded terms, exactly `count` suggestions, exactly `candidates` code candidates.
- Generative steps (`~`) show a spinner, can be re-run ("Suggest again", "Operationalize"), are validated, and P2/P3 outputs are reviewed by the human before they change the map. Responses are not streamed (the CLI JSON mode returns at once); each step's status is shown instead.

## 3. Layout, styling, interaction

- Three regions: concept map (top-left, horizontal SVG tidy tree via `d3-hierarchy`, scrollable), side panel (right, 440 px, tabs P1–P4), dataset table (bottom-left, 260 px, sticky header, 50 rows + "show more").
- Node color encodes origin (seed/human/data/knowledge); a ▦ badge shows the number of linked columns; the selected node gets a thick border.
- Pending suggestions are previewed as dashed **ghost nodes** in the map at the place they would be inserted; unchecking a suggestion removes its ghost.
- Columns matched in P2 / extracted in P4 / linked to the selected node in P1 are highlighted in the table.
- Each pipeline step is shown as a collapsible card labelled with the grammar notation (`[model_1 extract] → r7 data facets`), so every transformation is visible and inspectable.
- P4 candidates show code in a dark code block, validity/fidelity as small bars, the evaluator comment, and a ★ on the best one.
- Panels stay mounted when switching tabs, so in-progress results survive. Changing selection while a run is in flight does not corrupt it (results are tied to the node they were started for).
- Persistence: browser `localStorage` (map history + dataset). No accounts, no database.
- Plain CSS, system font, neutral slate palette with blue/teal/purple accents.

## 4. Libraries and stack

React 19 + TypeScript + Vite (client), Express 5 + tsx (server), zod (validation), d3-hierarchy (tree layout),
papaparse (CSV), vitest (tests), playwright-core (optional UI smoke script using an existing Chromium binary).

## 5. Verification done

- `npm run typecheck`, `npm run build`: pass. `npm test`: 5 tests pass (tools, sandbox, JSON extraction).
- `scripts/e2e.ts`: every model step of P2–P4 called against the live server with the real CLI — all succeeded.
- `scripts/ui-smoke.ts` in headless Chromium: P1 add+rename+link column; P2 suggestions → ghosts → accepted (6 nodes); P3 terms → expansion → suggestions → accepted (10 nodes); P4 round 1 accepted, executed on 120 rows, values shown in the table. All 22 transformations were reachable.

## 6. Did the design remind me of a published system?

Not of one specific system I can name with confidence. With opaque identifiers and no descriptions, the
structure alone (a graph co-present with a table; two suggestion pipelines, one through the table and one
through extracted-and-expanded language items; then generate → second-model evaluate → execute) did not
point unambiguously to a paper I know. The interpretation was assembled from partial resemblances, and
these choices came from that background knowledge rather than from the design:

- **Linking concept nodes to dataset columns** and treating the graph as a conceptual model of the data
  echoes systems such as **Tisane** (Jun et al.), where users author a conceptual graph of variables tied to a dataset.
- **Operationalizing a concept as model-generated code executed per row, with a loop until it works** echoes
  LLM feature-engineering work such as **CAAFE** (Hollmann et al.) and concept-scoring in **LLooM** (Lam et al.).
  The specific "validity + fidelity" rubric for model_2 is my own.
- **Keyword extraction → expansion → generation of new nodes** for P3 resembles LLM-assisted mind-mapping /
  brainstorming tools in general rather than one specific system.

The column-matching heuristic, the sample employee dataset, the ghost-node preview, the score threshold
and round limit, and the UI layout are my own choices and were not taken from any system.
