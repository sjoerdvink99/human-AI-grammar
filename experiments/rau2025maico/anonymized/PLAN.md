# PLAN — "System X"

The design gives six processes with only typed expressions (no goal, descriptions,
representation notes, references or images). I read it as an **exploration tool for many
LLM-generated variants of a program**: a seed program is varied by a model, the variants
are analysed with deterministic tools (features, similarity, projection, clustering,
statement graph, recombination), the user picks variants to run, and a run result can
seed the next round of generation.

Concrete domain (my default): **single JavaScript functions** with example inputs.
Default seed: a `slugify(title)` function.

## Stack (default taken, not confirmed by user)

- Frontend: Vite + React + TypeScript (single page, tabs per process).
- Backend: Express (TypeScript via `tsx`). Two endpoints need the server:
  `POST /api/generate` (model) and `POST /api/execute` (Node `vm` sandbox with timeout).
- Model: one function `callModel(prompt)` in `server/model.ts` that spawns
  `claude -p --output-format json` with `CLAUDECODE` removed from the env.
- Static analysis: `acorn` (parse) + `acorn-walk`; shared pure tool code in `shared/`.
- Tests: `vitest` for the tool functions. Persistence: in-memory + `localStorage`.

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 seed | artifact formal | seed JS function (code string) | `shared/types.ts` `Seed` |
| r2 genRequest | instruction record | `{instruction, count, examples}` (examples = JSON list of argument arrays) | `GenRequest` |
| r3 variants | artifact formal* | `{id, code, round, origin}`; r3_1 raw model output, r3_2 normalized, r3_3 bulk-edited, r3_4 next round | `Variant` |
| r4 features | artifact tabular | per-variant row: loc, statements, complexity, tokens, calls, regex use, loops… | `FeatureRow` |
| r5 matches | artifact tabular | pairwise token-similarity rows `{a,b,sim}` + similarity to seed | `MatchRow` |
| r6 projection | artifact spatial | 2D point per variant (classical MDS of 1−sim) | `Point` |
| r7 viewSpec | instruction record | `{colorBy, sizeBy, showLabels}` | `ScatterSpec` |
| r8 scatter | artifact visual | SVG scatter plot | `ScatterView` |
| r9 picked | selection categorical* | variant ids picked on the scatter | state |
| r10 compare | artifact visual | side-by-side code with diff vs seed | `CompareView` |
| r11 runSet | selection categorical* | variant ids checked for execution | state |
| r12 runs | artifact formal* | executed programs `{id, code, results[]}` | `Run` |
| r13 groupSpec | instruction record | `{method: kmeans/threshold/feature, k, threshold, feature}` | `GroupSpec` |
| r14 groups | label categorical* | group label per variant | `Record<id,label>` |
| r15 groupView | artifact visual | group cards + size bars | `GroupView` |
| r16 pickedGroups | selection categorical* | chosen group labels | state |
| r17 groupStats | artifact tabular | mean feature values per chosen group | `GroupStat` |
| r18 groupChart | artifact visual | grouped bar chart | `GroupChart` |
| r19 composed | artifact formal* | originals + one-point crossover children at statement boundaries (must parse) | `Variant` |
| r20 statements | artifact tabular | `{programId, index, text}` normalized statements | `StatementRow` |
| r21 stmtMatches | artifact tabular | canonical statement → program ids | `StatementMatch` |
| r22 stmtGraph | artifact graph | nodes = canonical statements, edges = consecutive in some program | `StmtGraph` |
| r23 graphLayout | artifact spatial | layered positions (x = mean position, y = spread) | `Point` |
| r24 graphSpec | instruction record | `{minEdgeWeight, showLabels, colorBy}` | `GraphSpec` |
| r25 graphView | artifact visual | SVG node-link view | `GraphView` |
| r26 pickedNodes | selection categorical* | selected statement nodes | state |
| r27 pathView | artifact visual | programs containing all picked nodes, lines highlighted | `PathView` |
| r28 runSet2 | selection categorical* | composed programs checked for execution | state |
| r29 runs2 | artifact formal* | executed composed programs | `Run` |
| r30 editSpec | instruction record | `{find, replace, regex, scope}` | `EditSpec` |

## Transformations

| process | step | code |
|---|---|---|
| P1 Generate | human specify r2 | `GenerateTab` form |
| | model generate~ r3_1 | `server/model.ts callModel` + `server/generate.ts` |
| | tool modify r3_1→r3_2 | `shared/normalize.ts normalizeVariants` |
| P2 Explore | tool extract r4 | `shared/features.ts extractFeatures` |
| | tool match r5 | `shared/similarity.ts matchVariants` |
| | tool translate r6 | `shared/projection.ts project` |
| | human specify r7 | `ExploreTab` encoding controls |
| | tool translate r8 | `ScatterView` |
| | human select r9 | click / shift-click / brush on scatter |
| | tool translate r10 | `CompareView` (`shared/diff.ts`) |
| | human select r11 | checkboxes in compare view |
| | tool execute r12 | `server/execute.ts runPrograms` |
| P3 Group | human specify r13 | `GroupTab` form |
| | tool assign r14 | `shared/grouping.ts assignGroups` |
| | tool translate r15 | `GroupView` |
| | human select r16 | click group cards |
| | tool extract r17 | `shared/grouping.ts groupStats` |
| | tool translate r18 | `GroupChart` |
| P4 Recombine | tool compose r19 | `shared/compose.ts composeVariants` |
| | tool extract r20 | `shared/statements.ts extractStatements` |
| | tool match r21+r22 | `shared/statements.ts matchStatements` |
| | tool translate r23 | `shared/statements.ts layoutGraph` |
| | human specify r24 | `RecombineTab` controls |
| | tool translate r25 | `GraphView` |
| | human select r26 | click nodes |
| | tool translate r27 | `PathView` |
| | human select r28 | checkboxes |
| | tool execute r29 | `server/execute.ts` |
| P5 Bulk edit | human specify r30 | `EditTab` form |
| | tool modify r3_2→r3_3 | `shared/bulkEdit.ts applyEdit` |
| P6 Reseed | human select r12→r1_2 | "Use as seed" on a run |
| | human specify r2_2 | same generate form, prefilled |
| | model generate~ r3_4 | same `callModel`, new round |

Processes 2–5 operate on the current variant collection (r3 latest version); earlier
versions/rounds are kept in a history list.

## Open choices (defaults taken)
Provider: Claude Code CLI. Persistence: localStorage. Layout: header with seed/round
status, tabs per process. Execution: server-side `vm` with 1 s timeout per call.
