# System X

![Screenshot of the rebuilt app](screenshot.webp)

A route-planning workbench built from the Human-AI grammar design in
[`design.json`](./design.json). A user enters a target structure string; deterministic tools triage
it; a model proposes candidate route graphs; the user compares, confirms, revises and re-constrains
the working route.

Structure strings are treated as opaque strings. The app does graph bookkeeping and makes no
chemical claims: the catalog, the ring metric and the "templates" used to enumerate revisions are
stand-ins so every transformation in the design is reachable and inspectable.

## Run

```bash
npm install
npm run dev        # server on :8787, client on :5173 (proxied)
# or
npm run build && npm start      # server serves dist on :8787
```

Model calls use the locally installed **Claude Code CLI** (`claude -p … --output-format json`,
started with `CLAUDECODE` removed from the environment). No API key is needed. Everything goes
through `callModel()` in [`server/provider.js`](./server/provider.js) — the single provider seam.
`MODEL_PROVIDER=mock` swaps in a deterministic stand-in; `CLAUDE_BIN` points at a different binary.

```bash
npm test           # node:test — tools, validation, prompt construction
npm run typecheck  # tsc --noEmit
```

## Design → code

### Representations

| identifier | role medium | where it lives |
| --- | --- | --- |
| `product_1` | artifact formal | `State.triage.product_1`, entered in `TargetPanel` |
| `availability_1` | label categorical | `State.triage.availability_1` |
| `largest_ring_1` | artifact numeric | `State.triage.largest_ring_1` |
| `ai_eligibility_1` | label categorical | `State.triage.ai_eligibility_1` |
| `route_1` | artifact graph | `State.route_1` (`seedRoute`, `src/state/route.ts`) |
| `route_constraints_1` / `_2` | instruction record | `State.route_constraints_1` / `State.route_constraints_2` |
| `ai_routes_1`* | artifact graph* | `State.ai_routes_1`, gallery in `CandidatePanel` |
| `route_confidences_1`* | evaluation numeric* | `State.route_confidences_1`, bar beside each candidate |
| `route_2` | artifact graph | `State.route_2`, owned by the centre canvas |
| `route_3` | artifact graph | `State.route_3` |
| `manual_route_1` + `reactants_1`* | artifact graph / formal* | `State.manual` (`ManualDecompose`) |
| `problematic_molecules_1`* | selection formal* | `State.problematic_molecules_1`, selected on the canvas |
| `ranking_preferences_1` | instruction record | `State.ranking_preferences_1` (`RevisePanel`) |
| `candidate_steps_1`* | selection graph* | `State.candidate_steps_1` |
| `candidate_plans_1`* | selection graph* | `State.candidate_plans_1` |
| `plan_scores_1`* | evaluation numeric* | `State.plan_scores_1` |
| `ranked_plans_1`* | selection graph* | `State.ranked_plans_1` |
| `chosen_revision_1` | selection graph | `State.chosen_revision_1` |

Earlier rounds of the working route are kept in `State.routeVersions` (`route_1`, `route_2·r0`,
`route_2·r1`, …, `route_3`) so the process-5 loop can be compared and reverted — see `VersionRail`.

### Transformations

| process · step | grammar | code |
| --- | --- | --- |
| 1 · 1 | `[tool_1 match]` | `matchAvailability` — `server/tools.js`; `POST /api/p1/match` |
| 1 · 2 | `[tool_2 extract]` | `extractLargestRing` — `server/tools.js`; `POST /api/p1/largest-ring` |
| 1 · 3 | `[tool_3 assign]` | `assignAiEligibility` — `server/tools.js`; `POST /api/p1/eligibility` |
| 1 · all | — | `POST /api/p1/triage` → `useSystem().runTriage` |
| 2 · 1 | `[model generate]~` | `generateAiRoutes` + `buildPrompt` — `server/model.js`; `POST /api/p2/generate` |
| 2 · 2 | `[tool_3 select]` | `selectBestRoute` — `server/tools.js`; `POST /api/p2/select` |
| 3 · 1 | `[human decompose]` | `ManualDecompose` → `saveManualDecomposition` |
| 4 · 1 | `[human select]` | `CandidatePanel` "Confirm as route_3" → `confirmRoute` |
| 5 · 1 | `[human select]` | node clicks in `RouteView` → `toggleProblematic` |
| 5 · 2 | `[human specify]` | preference controls in `RevisePanel` → `setPreferences` |
| 5 · 3 | `[tool_3 extract]` | `extractCandidateSteps` |
| 5 · 4 | `[tool_3 compose]` | `composeCandidatePlans` |
| 5 · 5 | `[tool_3 evaluate]` | `evaluatePlans` |
| 5 · 6 | `[tool_3 rank]` | `rankPlans` (all four: `POST /api/p5/revisions`) |
| 5 · 7 | `[human select]` | ranked list click → `chooseRevision` |
| 5 · 8 | `[human modify]` → loop | `applyPlan` / `POST /api/p5/apply` → `applyRevision`, round + 1 |
| 6 · 1 | `[human modify]` | `ConstraintsPanel` → `updateConstraints` (new record version) |

### Generative output (`~`)

`[model generate]~` is the only generative step. It has a loading state, a regenerate control, and
code-side validation in `validateCandidate`: malformed graphs, cycles, unreachable nodes, a wrong
target node, over-long routes, over-branched steps, avoided substrings and (when requested)
non-catalog leaves are all rejected and listed in the UI. The human reviews the candidates before
`route_3` is committed; `[tool_3 select]` only sets the working `route_2`.

### Process connections

`ai_eligibility_1` gates process 2: when it is not `eligible` the generate control is replaced by a
pointer to process 3 (manual decomposition), and the server refuses the call with 409. Processes 4,
5 and 6 all start from `route_2` and are reachable from the moment it exists; 5 and 6 feed back into
it, so 4 can be run again afterwards.
