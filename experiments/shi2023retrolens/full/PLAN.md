# Implementation plan — System X (retrosynthetic route construction)

Design: `design.json` (6 processes, 17 representations, no references, no images).

Per the experiment instructions, this plan is recorded rather than confirmed interactively; the
recommended default is taken for every open choice and implementation continues.

## Stack (repository was empty)

| Concern | Choice |
| --- | --- |
| Runtime | Node 20, ES modules, TypeScript everywhere |
| Frontend | React 18 + Vite, own SVG tree layout (no chart lib) |
| State | One plain-TS store (`src/state/store.ts`), subscribed via `useSyncExternalStore`, persisted to `localStorage` |
| Backend | Express, **stateless**: it only runs tools and the model step |
| Cheminformatics | `@rdkit/rdkit` (WASM) in the backend: SMILES parsing, canonicalisation, SVG depiction, atom/bond graph |
| Model | local `claude -p --output-format json` CLI, spawned with `CLAUDECODE` removed, behind the single function `callModel()` in `server/provider.ts` |
| Tests | Vitest over the tool functions and output validation |

## Representations

Identifier → type, contents, file. All types live in `shared/types.ts`; the live values live in the
store (`src/state/store.ts`) under the same names.

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| `product_1` | `Product` (`formal`) | target molecule as SMILES + canonical SMILES | `shared/types.ts` |
| `availability_1` | `Availability` (`categorical`) | `purchasable \| readily_available \| unavailable` from the catalog | `server/tools/availability.ts` |
| `largest_ring_1` | `LargestRing` (`numeric`) | size of the largest SSSR ring (0 if acyclic) | `server/tools/cheminformatics.ts` |
| `ai_eligibility_1` | `AiEligibility` (`categorical`) | `eligible \| too_complex \| no_deconstruction_needed` | `server/tools/allocation.ts` |
| `route_1/2/3` | `Route` (`graph`) | retrosynthetic tree: nodes = molecules, links = retro steps; versioned history kept | `shared/route.ts` |
| `route_constraints_1/2` | `RouteConstraints` (`record`) | max steps, max reactants/step, avoided + preferred reaction classes, require purchasable leaves | `shared/types.ts` |
| `ai_routes_1*` | `AiRoute[]` (`graph`) | alternative predicted routes, each a step list | `server/model/routePlanner.ts` |
| `route_confidences_1*` | `number[]` (`numeric`) | confidence per predicted route, shown as bars | same |
| `manual_route_1` | `ManualRoute` (`graph`) | one hand-entered deconstruction step (product → reactants + reaction) | `src/components/ManualDeconstruction.tsx` |
| `reactants_1*` | `Reactant[]` (`formal`) | reactant structures drawn for that step | same |
| `problematic_molecules_1*` | `ProblematicMolecule[]` (`selection`) | marked node ids + SMILES + problem kind | `src/components/RevisionPanel.tsx` |
| `ranking_preferences_1` | `RankingPreferences` (`record`) | criterion → weight | `shared/types.ts` |
| `candidate_steps_1*` | `CandidateStep[]` (`graph` selections) | earlier **manual** steps on the path to each problem | `server/tools/revision.ts` |
| `candidate_plans_1*` | `CandidatePlan[]` | combinations of candidate steps covering several problems | same |
| `plan_scores_1*` | `PlanScore[]` (`numeric`) | weighted criterion scores | same |
| `ranked_plans_1*` | `CandidatePlan[]` | plans ordered by score | same |
| `chosen_revision_1` | `CandidatePlan` (`selection`) | the plan the chemist picks | `src/components/RevisionPanel.tsx` |

## Transformations, in process order

| # | Step | Implementation | File |
| --- | --- | --- | --- |
| 1.1 | `[tool_1 match]` | `matchAvailability()` against a purchasable-catalog JSON, canonical-SMILES keyed | `server/tools/availability.ts` |
| 1.2 | `[tool_2 extract]` | `largestRing()` — RDKit atom/bond graph + smallest-cycle-per-bond ring perception | `server/tools/cheminformatics.ts` |
| 1.3 | `[tool_3 assign]` | `assignDeconstruction()` — available ⇒ no deconstruction; else largest ring ≤ 12 ⇒ AI, else chemist | `server/tools/allocation.ts` |
| 2.1 | `[model generate]~` | `generateAiRoutes()` — one prompt from `product_1 + route_1 + route_constraints_1`, validated JSON out | `server/model/routePlanner.ts` |
| 2.2 | `[tool_3 select]` | `selectHighestConfidence()` + `graftRoute()` ⇒ `route_2` | `server/tools/allocation.ts`, `shared/route.ts` |
| 3.1 | `[human decompose]` | reaction + reactant SMILES editor with live depiction; `applyManualRoute()` replaces the subtree | `src/components/ManualDeconstruction.tsx` |
| 4.1 | `[human select]` | alternatives sidebar; picking one regrafts ⇒ `route_3` | `src/components/AlternativesSidebar.tsx` |
| 5.1 | `[human select]` | click nodes in the tree to mark problems | `src/components/RevisionPanel.tsx` |
| 5.2 | `[human specify]` | criterion weight sliders | same |
| 5.3 | `[tool_3 extract]` | `extractCandidateSteps()` — backtrack manual ancestors | `server/tools/revision.ts` |
| 5.4 | `[tool_3 compose]` | `composeCandidatePlans()` — minimal step subsets ≤3 | same |
| 5.5 | `[tool_3 evaluate]` | `evaluatePlans()` — 5 criteria × weights | same |
| 5.6 | `[tool_3 rank]` | `rankPlans()` | same |
| 5.7 | `[human select]` | pick a ranked plan ⇒ `chosen_revision_1` | `src/components/RevisionPanel.tsx` |
| 5.8 | `[human modify]` | `applyRevision()` prunes the chosen steps, loops back to `route_2` | `shared/route.ts` |
| 6.1 | `[human modify]` | constraints form ⇒ `route_constraints_2` | `src/components/ConstraintsPanel.tsx` |

Images: none in the design.

## Open choices and the default taken

- **Model provider** → local `claude` CLI (`-p`, `--output-format json`, `--model sonnet`, `CLAUDECODE` unset), isolated in `callModel()` so it can be swapped.
- **Persistence** → browser `localStorage` snapshot of the whole representation state; the server stays stateless.
- **Layout** → three columns: target/assessment/constraints left, route tree centre, alternatives + revision sidebar right, process trace along the bottom.
- **"Chemical structure editor"** (process 3) → a SMILES-entry editor with live RDKit depiction and validation, not a mouse-driven 2D sketcher; a sketcher is out of scope for this build.
- **Purchasable database** (tool_1) → bundled JSON catalog of ~120 common building blocks, matched on canonical SMILES.
- **Problem kinds** for `problematic_molecules_1` → fixed set: low yield, hazardous, expensive, unavailable, low selectivity.
- **Ranking criteria** → fixed set of five (coverage, fewest changes, step recency, availability gain, AI re-plan ability) with weight sliders.

## Noted divergence between expressions and descriptions

Process 3's expression ends in `(manual_route_1: artifact graph) + (reactants_1: artifact formal)*`,
while its description says the step is incorporated into the retrosynthetic tree. The
implementation stores the step as `manual_route_1` + `reactants_1` and then applies it to the route,
replacing the downstream subtree; no extra transformation is introduced.
