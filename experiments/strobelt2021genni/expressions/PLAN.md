# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Everything below about *meaning* is inferred from identifiers and structure, then taken as the default (experiment rules: no confirmation round).

## Interpretation

A **controllable data-to-text** workbench. A tabular dataset of records (rows) is verbalised by a model
(`model_1`) that writes text as a sequence of **segments, each labelled with a categorical "state"**
(which field/content type the segment expresses). Users build a **constraint graph** — a directed graph over
states from START to END — that limits which state sequences (i.e. "templates") the generator may follow.
The graph is seeded from a human-written example (process 2), grown from alternatives found by exploring a
**beam tree** of candidate state sequences (process 3), hand-edited (4), tested on samples from the dataset (5)
and on synthetic inputs over field ranges (6), and finally exported as code (7).

State vocabulary (fixed set, enforced in code): one state per dataset column + `other` (connective/filler text).

## Stack (repo was empty)

- Backend: Node 20 + Express + TypeScript (run with `tsx`). Model calls via `claude -p --output-format json`
  with `CLAUDECODE` removed from env, all behind `callModel()` in `server/model.ts`.
- Frontend: Vite + React + TypeScript, no UI library; graph drawn as SVG with a simple layered layout.
- Persistence: in memory on the server + localStorage-free (state lives in a React store; graph versions kept in a list).
- Dataset: bundled synthetic restaurant dataset (generated deterministically), CSV upload also supported.

## Representations

| id | type | contents | file |
|---|---|---|---|
| dataset | `Row[]` (tabular) | rows of string fields | `server/dataset.ts`, `src/views/DatasetTable.tsx` |
| input | `Record<string,string>` | the selected row | `src/state.ts` |
| generated_text / generated_states | `Segment[]` = `{text, state}` | model_1 text, each segment labelled | `src/types.ts` |
| manual_text | string | user-written description of input | `src/views/ExampleView.tsx` |
| inferred_states | `Segment[]` | model_2 segmentation of manual_text | |
| selected_example | categorical: which candidate (generated or manual) is the example | | |
| constraint_graph (v1,v2,v3) | `{nodes: string[], edges: [from,to][]}` with START/END | versions kept in history | `shared/graph.ts`, `src/views/GraphView.tsx` |
| beam_tree | prefix tree of state sequences of k candidates | `shared/graph.ts` `buildBeamTree` | `src/views/BeamTree.tsx` |
| beam_path | selected prefix (node path in beam tree) | | |
| alternative_text / alternative_states | `Candidate[]` continuing the prefix | | |
| selected_alternative | index of chosen alternative | | |
| forecast_inputs | `Row[]` sampled from dataset | | `src/views/ForecastView.tsx` |
| forecast_texts / forecast_states | `Candidate[]` per row + validity | | |
| field_ranges | `Record<field, string[]>` | instruction form | `src/views/RangeView.tsx` |
| range_inputs | cartesian product rows (capped at 12) | | |
| range_texts / range_states | Candidate per row | | |
| controlled_code | Python source | | `shared/codegen.ts`, `src/views/CodeView.tsx` |

## Transformations

| process | step | implementation |
|---|---|---|
| 1 | human select | click a row in DatasetTable → `input` |
| 1 | model_1 generate~ | `POST /api/generate` → `model1Generate(input, graph?, prefix?, k)` |
| 2 | human specify | textarea "write your own description" |
| 2 | model_2 assign | `POST /api/assign` → `model2Assign(input, text)` |
| 2 | human select | choose the example (manual segmentation or a generated candidate) via radio |
| 2 | tool compose | `composeGraph(graph, states)` adds the path START→…→END |
| 3 | tool extract | `buildBeamTree(candidates)` over the k generated candidates |
| 3 | human select | click a node in the beam tree → prefix path |
| 3 | model_1 generate~ | `/api/generate` with prefix → alternatives |
| 3 | human select | pick an alternative |
| 3 | tool compose | `composeGraph` → constraint_graph_2 |
| 4 | human modify | GraphView editor: add/remove edges, remove nodes, add node → constraint_graph_3 |
| 5 | tool select | `sampleRows(dataset, n)` |
| 5 | model_1 generate~ | constrained generation per row, validated against graph |
| 5 | human modify (loop) | "Edit graph & re-forecast": edit graph in the same panel, rerun |
| 6 | human specify | per-field multi-select of values |
| 6 | tool execute | `expandRanges` cartesian product (cap 12) |
| 6 | model_1 generate~ | constrained generation per row |
| 7 | tool translate | `graphToPython(graph)` |

Constrained generation: the model gets the graph as an allowed-transition list; server validates each
candidate's state sequence is a START→END path and that states are in the vocabulary; invalid candidates are
retried once, and if still invalid they are shown flagged as "violates constraints".

## Open choices (defaults taken)

- Model: `claude -p`, model `sonnet` (override with `CLAUDE_MODEL`).
- Layout: single page; left = dataset table, center = input + generation + beam tree, right = constraint graph; bottom tabs for Forecast / Ranges / Code.
- No step added beyond the design.
