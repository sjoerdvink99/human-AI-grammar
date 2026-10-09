# System X — explore many model-written variants of a program

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the Human-AI grammar design in `design.json`. You write a seed JavaScript
function and a request. A model writes many variants of it. Deterministic tools then let you
map, group, recombine, bulk-edit and run the variants. Any run can become the next seed.

## Run

```bash
npm install
npm run dev        # API on :3001 (tsx) + Vite on :5173 → open http://localhost:5173
npm test           # tool unit tests + a jsdom walkthrough of all six processes
npm run build      # typecheck + production bundle; then `npm start` serves dist/ on :3001
```

Model calls go through the locally installed Claude Code CLI (`claude -p --output-format json`,
started without the `CLAUDECODE` env var). Set `MODEL=<id>` or `CLAUDE_BIN=<path>` to override.
To use a different provider, replace the body of `callModel` in `server/model.ts`.

## Design → code

| Process | Step | Code |
|---|---|---|
| P1 Generate | `(r1_1)` seed | `src/tabs/GenerateTab.tsx` seed editor, `Seed` in `shared/types.ts` |
| | `[human specify]` → `r2_1` | Generate form (instruction, count, example inputs) |
| | `[model generate]~` → `r3_1*` | `server/generate.ts generateVariants` → `server/model.ts callModel` |
| | `[tool modify]` → `r3_2*` | `shared/normalize.ts normalizeVariants` |
| P2 Explore & run | `[tool extract]` → `r4` | `shared/features.ts extractFeatures` |
| | `[tool match]` → `r5` | `shared/similarity.ts matchVariants` |
| | `[tool translate]` → `r6` | `shared/projection.ts project` (classical MDS) |
| | `[human specify]` → `r7` | colour/size/label controls in `src/tabs/ExploreTab.tsx` |
| | `[tool translate]` → `r8` | `src/components/Scatter.tsx` |
| | `[human select]` → `r9*` | click / shift-click / brush on the map, or a feature-table row |
| | `[tool translate]` → `r10` | compare cards with diff vs seed (`shared/diff.ts`) |
| | `[human select]` → `r11*` | run checkboxes on the compare cards |
| | `[tool execute]` → `r12*` | `server/execute.ts runPrograms` via `POST /api/execute` |
| P3 Group | `[human specify]` → `r13` | grouping-rule form in `src/tabs/GroupTab.tsx` |
| | `[tool assign]` → `r14*` | `shared/grouping.ts assignGroups` |
| | `[tool translate]` → `r15` | group cards with size bars |
| | `[human select]` → `r16*` | click group cards |
| | `[tool extract]` → `r17` | `shared/grouping.ts groupStats` |
| | `[tool translate]` → `r18` | `GroupChart` in `GroupTab.tsx` |
| P4 Recombine | `[tool compose]` → `r19*` | `shared/compose.ts composeVariants` |
| | `[tool extract]` → `r20` | `shared/statements.ts extractStatements` |
| | `[tool match]` → `r21 + r22` | `shared/statements.ts matchStatements` |
| | `[tool translate]` → `r23` | `shared/statements.ts layoutGraph` |
| | `[human specify]` → `r24` | graph filter controls in `src/tabs/RecombineTab.tsx` |
| | `[tool translate]` → `r25` | statement graph SVG |
| | `[human select]` → `r26*` | click statement nodes |
| | `[tool translate]` → `r27` | programs containing all picked statements, lines highlighted |
| | `[human select]` → `r28*` | checkboxes |
| | `[tool execute]` → `r29*` | `server/execute.ts runPrograms` |
| P5 Bulk edit | `[human specify]` → `r30` | find/replace form in `src/tabs/EditTab.tsx` |
| | `[tool modify]` → `r3_3*` | `shared/bulkEdit.ts applyEdit` (new version; earlier ones can be restored) |
| P6 Reseed | `[human select]` r12 → `r1_2` | "Use as seed" in `src/components/RunsTable.tsx` → `reseed` in `src/App.tsx` |
| | `[human specify]` → `r2_2` | the same Generate form, prefilled |
| | `[model generate]~` → `r3_4*` | same `generateVariants` call; the result becomes a new round with no normalization step |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
