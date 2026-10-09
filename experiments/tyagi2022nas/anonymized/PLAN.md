# PLAN — System X

The design (`design.json`) has six processes, no goal, no descriptions, no
representation descriptions, no references and no images. Every transformation
is a `tool` or `human` step — **there are no model steps**, so no Claude CLI
call is needed (see NOTES.md).

## Interpretation (my recommended default, taken without confirmation)

Reading the structure alone, the design describes a **causal-structure
exploration tool for tabular data**:

1. Pick a dataset, get an initial DAG from the data, edit it by hand, fit
   (train) a linear-Gaussian structural model on it.
2. A **genetic algorithm** over graphs: genomes (numeric vectors) are generated
   from the trained weights, decoded to DAGs, scored twice (data fit, agreement
   with the user's graph), selected (elites + parents), recombined
   (crossover), mutated, decoded and merged back into the population — a loop
   run for a fixed number of generations.
3. A **graph landscape**: graphs generated around the user graph are matched to
   a shared edge table, projected to 2-D (MDS), and drawn as a scatter plot;
   clicking a point renders that graph.
4. **Brushing** a region of the landscape selects the graphs inside it and
   breeds new genomes / graphs from them.
5. **Consensus**: extract the edge-frequency matrix of the population; the user
   picks edges from it and applies them to their graph (new graph version).
6. **Pick a final graph** by a chosen criterion and report its evaluation.

## Stack

Empty repo → Vite + React 18 + TypeScript, all tools in plain TS modules
(`src/lib`), state in one `useReducer` store, Vitest for tests. No backend
(no model steps; nothing to keep secret). Everything in memory, no persistence.

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 | `Dataset[]` (artifact tabular)* | bundled synthetic datasets + uploaded CSVs | `src/lib/datasets.ts` |
| r2 | `Dataset` | the chosen table (numeric columns) | `src/state.ts` |
| r3 | `Graph` (versions r3_1, r3_2, r3_3) | DAG over the columns: adjacency matrix | `src/lib/graph.ts`, `state.graphVersions` |
| r4 | `TrainedModel` (artifact numeric) | weighted adjacency (OLS coefficients) + residual variances | `src/lib/process1.ts` |
| r5 | `TrainEvaluation` (evaluation numeric) | per-node R², total BIC score | `src/lib/process1.ts` |
| r6 | `Genome[]` (artifact numeric)* | real vector n×n of edge weights (r6_1 initial, r6_2 bred from brush) | `src/lib/process2.ts` |
| r7 | `Individual[]` (artifact graph)* | population of DAGs | `src/lib/process2.ts` |
| r8 | `number[]` (evaluation numeric)* | data-fit score (−BIC/N) per individual | `src/lib/scoring.ts` |
| r9 | `number[]` (evaluation numeric)* | agreement with user graph r3_2 (1 − SHD/max) | `src/lib/scoring.ts` |
| r10 | selection graph* | elites carried to next generation | `src/lib/process2.ts` |
| r11 | selection graph* | parents chosen by tournament | `src/lib/process2.ts` |
| r12 | `Genome[]` | children genomes (r12_1 crossover, r12_2 mutated) | `src/lib/process2.ts` |
| r13 | `Graph[]` | decoded children | `src/lib/process2.ts` |
| r14 | `Graph[]` | landscape graphs generated around r3_2 | `src/lib/process3.ts` |
| r15 | tabular | match table: graph × candidate-edge indicators + SHD to r3_2 | `src/lib/process3.ts` |
| r16 | spatial | 2-D MDS coordinates per graph | `src/lib/process3.ts` |
| r17 | visual | landscape scatter plot (+ r8 histogram strip) | `src/components/LandscapeView.tsx` |
| r18 | selection graph | clicked landscape point | `state.landscapePick` |
| r19 | visual | node-link rendering of r18, edges coloured vs r3_2 | `src/components/GraphView.tsx` |
| r20 | selection spatial | brushed rectangle on r17 | `LandscapeView` |
| r21 | selection graph* | landscape graphs inside r20 | `src/lib/process4.ts` |
| r22 | `Graph[]` | graphs decoded from r6_2 | `src/lib/process4.ts` |
| r23 | numeric | edge-frequency matrix of r7 | `src/lib/process5.ts` |
| r24 | selection graph* | edges (cells) picked by user | `EdgeFrequencyMatrix.tsx` |
| r25 | instruction categorical | criterion: best fit / simplest good / most typical | `PickBest.tsx` |
| r26 | Graph | the selected graph | `src/lib/process6.ts` |
| r27 | evaluation numeric | structural metrics of r26 (edges, density, max in-degree, longest path, fit) | `src/lib/process6.ts` |

## Transformations

| # | step | function / component |
|---|---|---|
| P1 | human select r1→r2 | `DatasetPicker` |
| P1 | tool select →r3_1 | `selectInitialGraph` (partial-correlation edge selection) |
| P1 | human modify r3_1→r3_2 | `GraphEditor` |
| P1 | tool train →r4,r5 | `trainModel` |
| P2 | tool generate →r6_1 | `generateGenomes` |
| P2 | tool translate →r7 | `decodeGenome` |
| P2 | tool evaluate →r8 | `fitScore` |
| P2 | tool evaluate →r9 | `agreementScore` |
| P2 | tool select →r10,r11 | `selectSurvivors` |
| P2 | tool compose →r12_1 | `crossover` |
| P2 | tool modify →r12_2 | `mutate` |
| P2 | tool translate →r13 | `decodeGenome` |
| P2 | tool compose →r7 (loop) | `mergePopulation`; loop checked in code for G generations, history kept |
| P3 | tool generate →r14 | `generateLandscapeGraphs` |
| P3 | tool match →r15 | `matchGraphs` |
| P3 | tool translate →r16 | `projectMDS` |
| P3 | tool compose →r17 | `LandscapeView` |
| P3 | human select →r18 | click on a point |
| P3 | tool translate →r19 | `GraphView` |
| P4 | human select →r20 | brush rectangle |
| P4 | tool select →r21 | `graphsInRegion` |
| P4 | tool generate →r6_2 | `breedFromGraphs` |
| P4 | tool translate →r22 | `decodeGenome` |
| P5 | tool extract →r23 | `edgeFrequency` |
| P5 | human select →r24 | click cells in `EdgeFrequencyMatrix` |
| P5 | human modify →r3_3 | "Apply to my graph" → `applyConsensus` |
| P6 | human specify →r25 | criterion buttons |
| P6 | tool select →r26 | `pickGraph` |
| P6 | tool evaluate →r27 | `evaluateGraph` |

## Images
None in the design.

## Open choices (defaults taken)
- Model provider: none needed (no model steps).
- Persistence: none (in-memory).
- Layout: single page, numbered panels per process, top to bottom.
