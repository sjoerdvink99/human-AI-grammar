# Implementation plan — "System X"

Design: `design.json` (6 processes, no goal/description/representations/references/images given).

Read as: a **route planning workbench**. A user enters a target structure (`product_1`, formal).
Deterministic tools check catalog availability, extract a ring metric, and assign AI eligibility.
A model then proposes candidate route graphs; tools and the human select, inspect, revise and
constrain the working route. All state is route-graph state, versioned (`route_1 → route_2 → route_3`).

Since the design gives no `representations` block, every identifier's contents is **inferred**
below (recorded again in NOTES.md).

## Representations

| identifier | role medium | contents (inferred) | file |
| --- | --- | --- | --- |
| `product_1` | artifact formal | target structure string (SMILES-like), entered by human | `src/state/store.ts` |
| `availability_1` | label categorical | `in_stock` \| `not_in_stock` from local catalog | `server/tools.js` |
| `largest_ring_1` | artifact numeric | size of largest ring in the structure string | `server/tools.js` |
| `ai_eligibility_1` | label categorical | `eligible` \| `ineligible` \| `already_available` | `server/tools.js` |
| `route_1` | artifact graph | initial route: single target node, no steps | `src/state/route.ts` |
| `route_constraints_1/2` | instruction record | `{ maxSteps, maxBranching, requireAvailableLeaves, avoidMotifs[], notes }` | `src/components/ConstraintsPanel.tsx` |
| `ai_routes_1` | artifact graph* | candidate route graphs from the model | `server/model.js` schema |
| `route_confidences_1` | evaluation numeric* | one 0–1 confidence per candidate | same |
| `route_2` | artifact graph | working route (tool-selected, then human-edited) | `src/state/store.ts` |
| `route_3` | artifact graph | route confirmed by human choice | `src/state/store.ts` |
| `manual_route_1` | artifact graph | human-authored route | `src/components/ManualDecompose.tsx` |
| `reactants_1` | artifact formal* | precursor strings the human typed | same |
| `problematic_molecules_1` | selection formal* | node ids/strings selected in the route view | `src/components/RouteView.tsx` |
| `ranking_preferences_1` | instruction record | `{ weights:{feasibility,availability,brevity}, strategy }` | `src/components/RevisePanel.tsx` |
| `candidate_steps_1` | selection graph* | single alternative steps enumerated from a step library | `server/tools.js` |
| `candidate_plans_1` | selection graph* | step combinations composed into sub-plans | `server/tools.js` |
| `plan_scores_1` | evaluation numeric* | score per plan | `server/tools.js` |
| `ranked_plans_1` | selection graph* | plans sorted by score | `server/tools.js` |
| `chosen_revision_1` | selection graph | the plan the human picked | `src/state/store.ts` |

## Transformations

| process/step | grammar | code | file |
| --- | --- | --- | --- |
| 1.1 | `[tool_1 match]` | `matchAvailability` | `server/tools.js` |
| 1.2 | `[tool_2 extract]` | `extractLargestRing` | `server/tools.js` |
| 1.3 | `[tool_3 assign]` | `assignAiEligibility` | `server/tools.js` |
| 2.1 | `[model generate]~` | `generateAiRoutes` → `callModel` | `server/model.js`, `server/provider.js` |
| 2.2 | `[tool_3 select]` | `selectBestRoute` (highest confidence) | `server/tools.js` |
| 3.1 | `[human decompose]` | `ManualDecompose` | `src/components/ManualDecompose.tsx` |
| 4.1 | `[human select]` | `confirmRoute` → `route_3` | `src/components/CandidatePanel.tsx` |
| 5.1 | `[human select]` | node selection in route view | `src/components/RouteView.tsx` |
| 5.2 | `[human specify]` | ranking preferences form | `src/components/RevisePanel.tsx` |
| 5.3 | `[tool_3 extract]` | `extractCandidateSteps` | `server/tools.js` |
| 5.4 | `[tool_3 compose]` | `composeCandidatePlans` | `server/tools.js` |
| 5.5 | `[tool_3 evaluate]` | `evaluatePlans` | `server/tools.js` |
| 5.6 | `[tool_3 rank]` | `rankPlans` | `server/tools.js` |
| 5.7 | `[human select]` | pick ranked plan → `chosen_revision_1` | `src/components/RevisePanel.tsx` |
| 5.8 | `[human modify]` | apply revision → new `route_2`, loop back | `src/state/store.ts` |
| 6.1 | `[human modify]` | edit constraints → `route_constraints_2` | `src/components/ConstraintsPanel.tsx` |

Images: none in the design.

## Open choices (defaults taken, no confirmation per experiment instructions)

- **Stack**: Vite + React + TypeScript client, Express (ESM JS) server. Server proxied in dev, serves `dist` in prod.
- **Model provider**: local `claude` CLI (`claude -p --output-format json`), `CLAUDECODE` removed from env, behind `callModel()` in `server/provider.js`.
- **Persistence**: in-memory on the client (single session); no DB.
- **Layout**: three columns — target/eligibility rail, route canvas (SVG, layered), right inspector with constraints / candidates / revise tabs.
- **Validation**: model output parsed and schema-checked; invalid candidates dropped, constraints re-checked in code.
