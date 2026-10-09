# PLAN — implementing "System X" from design.json

The design has six processes but no goal, no descriptions, no representation
descriptions, no references and no images. Every identifier therefore needs an
inferred meaning. The media and operations point to one reading that fits all
six processes:

> **A workspace for turning source code into flowcharts.** You paste a
> program (formal). Deterministic tools detect its language, measure it and
> assign a complexity tier. A model generates several candidate flowcharts
> (graph) with quality scores. A tool picks the best one as the working
> flowchart. Then you can switch to another candidate, adjust the generation
> settings, decompose the program by hand into parts, or select code-bearing
> nodes and have a tool propose, score and rank subgraphs that you collapse
> into a group node.

(Default taken without waiting for confirmation, as the experiment instructs.)

## Stack (default)

- Vite + React + TypeScript frontend; Express + TypeScript backend run with `tsx`.
- `@dagrejs/dagre` for graph layout, rendered as SVG. `highlight.js` for code highlighting.
- `zod` to validate model output.
- Model provider: the local `claude -p --output-format json --json-schema … --tools ""`,
  spawned with `CLAUDECODE` removed from the environment, behind one function `callModel()` in
  `server/model.ts`.
- Persistence: browser `localStorage` for the session (code, config, graph versions).
- Tests: vitest for the deterministic tools.

## Representations

| id | role / medium | inferred contents | type / file |
|---|---|---|---|
| r1 `code` | artifact formal | the program's source text | `string`, `src/state.ts` |
| r2 `language` | label categorical | detected language ∈ {python, javascript, typescript, java, c, cpp, go, rust, ruby, unknown} | `Language`, `src/shared/types.ts` |
| r3 `metrics` | artifact numeric | lines, code lines, functions, branches, loops, max nesting, cyclomatic estimate | `CodeMetrics` |
| r4 `complexity` | label categorical | complexity tier ∈ {simple, moderate, complex} | `ComplexityTier` |
| r5 `flowchart` | artifact graph | working flowchart: nodes {id, kind, label, code} + edges {source, target, label}; versions kept (r5_1 start, r5_2 auto-selected/edited, r5_3 human-chosen) | `Flowchart` |
| r6 `genConfig` | instruction record | generation settings: candidate count, detail level, orientation, focus note | `GenConfig` |
| r7 `candidates` | artifact graph * | candidate flowcharts from the model | `Flowchart[]` |
| r8 `candidateScores` | evaluation numeric * | one 0–1 score per candidate (model self-rating, clamped) | `number[]` |
| r9 `partGraph` | artifact graph | human-made graph of program parts | `Flowchart` |
| r10 `codeParts` | artifact formal * | code chunks from the human's split | `CodePart[]` |
| r11 `selectedSnippets` | selection formal * | code snippets of the flowchart nodes the human selected | `{nodeId, code}[]` |
| r12 `groupQuery` | instruction record | hops, max size, objective (cohesion / compactness / coverage) | `GroupQuery` |
| r13 `extracted` | selection graph * | k-hop neighbourhoods around selected nodes | `SubgraphSel[]` |
| r14 `composed` | selection graph * | singles + unions of extracted subgraphs, connected, size-limited | `SubgraphSel[]` |
| r15 `subgraphScores` | evaluation numeric * | score per composed subgraph | `number[]` |
| r16 `ranked` | selection graph * | composed subgraphs sorted by score (top 8) | `SubgraphSel[]` |
| r17 `chosenSubgraph` | selection graph | the subgraph the human picked | `SubgraphSel` |

## Transformations

| process | step | implementation | file |
|---|---|---|---|
| 1 | `[tool_1 match]` r1 → r2 | `matchLanguage(code)` regex signatures | `src/shared/tools/analyze.ts` |
| 1 | `[tool_2 extract]` → r3 | `extractMetrics(code, lang)` | same |
| 1 | `[tool_3 assign]` → r4 | `assignComplexity(metrics)` (tool_3 = the `graphEngine` tool family) | same |
| 2 | `[model generate]~` r5_1+r1+r4+r6 → r7*+r8* | `POST /api/generate` → `generateFlowcharts()` → `callModel()` | `server/generate.ts`, `server/model.ts` |
| 2 | `[tool_3 select]` → r5_2 | `selectBest(candidates, scores)` | `src/shared/tools/graphEngine.ts` |
| 3 | `[human decompose]` r5_1+r1+r4 → r9+r10* | Decompose view: click lines to set split points, name parts, toggle edges | `src/views/DecomposeView.tsx` |
| 4 | `[human select]` r5_2+r7*+r8* → r5_3 | Candidates gallery, "Use this flowchart" | `src/views/CandidatesPanel.tsx` |
| 5 | `[human select]` → r11* | click/shift-click nodes in the flowchart | `src/components/GraphView.tsx`, `src/views/GroupPanel.tsx` |
| 5 | `[human specify]` → r12 | query form | `GroupPanel.tsx` |
| 5 | `[tool_3 extract]` → r13* | `extractNeighborhoods` | `graphEngine.ts` |
| 5 | `[tool_3 compose]` → r14* | `composeSubgraphs` | `graphEngine.ts` |
| 5 | `[tool_3 evaluate]` → r15* | `evaluateSubgraphs` | `graphEngine.ts` |
| 5 | `[tool_3 rank]` → r16* | `rankSubgraphs` | `graphEngine.ts` |
| 5 | `[human select]` → r17 | click a ranked candidate (previewed on the graph) | `GroupPanel.tsx` |
| 5 | `[human modify]` → r5_2 (loop) | "Collapse into group" with a name → `collapseSubgraph`; history kept with undo | `GroupPanel.tsx`, `graphEngine.ts` |
| 6 | `[human modify]` r6_1 → r6_2 | settings form | `src/views/ConfigPanel.tsx` |

## Triggers (inferred; no process descriptions)
- Process 1 runs automatically (debounced) whenever the code changes.
- Process 2 runs on "Generate flowcharts"; `tool_3 select` runs as soon as candidates arrive.
- Processes 3–6 are separate modes/panels, available once their inputs exist.
- r5_1 (start graph) is empty by default; the user can import a JSON graph as r5_1.

## Images
None in the design.

## Open choices → defaults
Layout: three columns (code | flowchart | side panel with tabs). Persistence: localStorage.
Model: Claude Code CLI default model. Number of candidates: 3.
