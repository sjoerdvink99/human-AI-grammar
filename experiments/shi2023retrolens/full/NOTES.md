# Implementation notes

What follows is every decision the design in `design.json` did not determine, and what I chose. The
design fixed the processes, the representations, the actors, the roles and media, the 12-atom ring
threshold, the loop in process 5, and which representations each step may use. Everything below was
open.

## Stack and architecture

| Decision | Choice | Why |
| --- | --- | --- |
| Language | TypeScript throughout | the grammar is a type discipline; `shared/types.ts` can hold one type per representation |
| Frontend framework | React 19 + Vite | nothing existed in the repository; the design needs one view with live, shared state |
| State management | a hand-written store (`src/state/store.ts`) with `useSyncExternalStore` | one object whose fields are the design's identifiers reads more clearly than a library's idioms, and no library was needed |
| Backend | Express 5, **stateless** | the only things that need a server are RDKit (WASM) and the model CLI; keeping route state in the client avoided inventing a session model the design does not describe |
| Persistence | the whole store snapshotted to `localStorage` | the design says nothing about accounts, projects or sharing; this keeps a session across reloads with no schema |
| Node version | Node 20, run through `tsx` | no build step for the server |
| Tests | Vitest, over the tool functions, output validation, and a whole-design walkthrough | no test setup existed |
| Repository layout | `shared/`, `server/`, `src/`, `tests/` | `shared/` is what both the browser and the server need (types + route operations) |

## Model provider and model steps

- **Provider.** No API key, so `callModel()` in `server/provider.ts` spawns the local
  `claude -p --output-format json --model sonnet --allowed-tools '' --append-system-prompt …`, with
  `CLAUDECODE` and `CLAUDE_CODE_SSE_PORT` deleted from the child environment. It is the only place
  in the codebase that knows how a model is reached; `SYSTEMX_MODEL`, `SYSTEMX_CLAUDE_BIN` and
  `SYSTEMX_MODEL_TIMEOUT_MS` override the defaults.
- **Model choice.** `sonnet`, not `opus`: route prediction here is a short structured generation
  called repeatedly and interactively.
- **Structured output.** The CLI gives text, not a JSON schema mode, so the prompt states an exact
  JSON contract and `extractJson()` pulls the first balanced JSON value out of the reply, tolerating
  code fences and surrounding prose. Every field is then validated; nothing is trusted.
- **Prompt for `[model generate]~`.** Built only from the preceding state: `product_1` and its
  canonical form, `availability_1`, `largest_ring_1`, `ai_eligibility_1`, the path through `route_1`
  down to the molecule being continued (plus the other open leaves), and `route_constraints_1`
  rendered as a list of rules. The system prompt casts the model as a retrosynthesis planner that
  replies in JSON only.
- **Number of alternatives.** Four per call. The design says `ai_routes_1` is a collection but not
  how large; four fills a sidebar without a long wait.
- **Output schema.** `{routes: [{confidence, rationale, steps: [{product, reaction_name, reactants,
  conditions}]}]}`. `rationale` and `conditions` are not in the design — they are what made the
  alternatives legible; both are optional and purely displayed.
- **Validation (the part the design asks to be enforced, not merely requested).** A predicted route
  is rejected unless: every SMILES parses under RDKit; the first step deconstructs `product_1`;
  every later step deconstructs a molecule an earlier step introduced; no step lists its own product
  as a reactant; step count ≤ `maxSteps`; reactants per step ≤ `maxReactantsPerStep`; no reaction
  name matches an avoided class; and, when `requirePurchasableLeaves` is set, every leaf is in the
  catalog. Confidences are clamped to [0, 1], duplicates are dropped, and rejections are shown in
  the UI with their reason. Process 2 refuses to run at all unless
  `ai_eligibility_1 === 'eligible'`, so `tool_3`'s allocation is binding rather than advisory.
- **Generative handling (`~`).** A loading state while the call runs, a *Regenerate* button, the
  validation above, and a human step after it: the selected route is shown in the tree and can be
  swapped or replaced before anything else happens to it.

## Cheminformatics (the parts the design names only as tools)

- **`tool_2`, the cheminformatics toolkit** → `@rdkit/rdkit` (WASM) in the backend for SMILES
  parsing, canonicalisation and 2D depiction. RDKit's minimal JS build reports ring *counts* but not
  ring *sizes*, so `largest_ring_1` is computed by my own ring perception: for every bond, the
  shortest cycle through it (BFS with that bond removed), keeping the |bonds| − |atoms| + components
  smallest distinct rings. Tested against fused, spiro, macrocyclic and acyclic cases.
- **"largest ring" measured in atoms**, matching the design's "threshold of 12 atoms"; a
  14-membered macrolactam is therefore allocated to the chemist and a fused aromatic is not.
- **`tool_1`, the purchasable molecule database** → a bundled JSON catalog of 129 common building
  blocks, indexed by canonical SMILES. The design distinguishes "commercially or readily available",
  so each entry carries a tier and `availability_1` has three values: `purchasable`,
  `readily_available`, `unavailable`. No external supplier API is called — the design does not ask
  for one and this keeps the app offline apart from the model.
- **Depiction** is served as SVG from `GET /api/depict`, so the browser never loads the WASM module.

## Representation details the design left open

- **`route` data model.** A tree whose nodes are molecules and whose children are the reactants of
  the reaction that makes them, each node carrying `origin` (`target` / `ai` / `manual`),
  `reactionName`, `conditions` and the `ai_routes_1` id it came from. A tree, not a DAG: the design
  says "retrosynthetic tree".
- **Route versions.** `route_1`, `route_2` and `route_3` are entries of a `routeHistory` array with
  a monotonic revision number, so processes 4 and 5 can compare rounds and revert, and the version
  strip above the tree exposes that. Acting on an earlier version discards the later ones, as in any
  undo history.
- **`route_constraints`** (the design says only "chemist-set requirements"): max steps, max reactants
  per step, require-purchasable-leaves, avoided reaction classes, preferred reaction classes, and a
  free-text note. The thirteen reaction classes offered are a fixed vocabulary I picked.
- **`problematic_molecules_1`** carries a problem kind from a fixed set — low yield, hazardous,
  expensive, unavailable, poor selectivity — alongside the node reference. The design's description
  says only "marks those molecules".
- **`ranking_preferences_1`** became five criteria with 0–1 weight sliders: problem coverage, fewest
  changes, late-steps-first, availability gain, and whether the AI planner could re-plan the
  reopened molecules. The design says "criteria and weights" without saying which; the scoring is
  `Σ wᵢcᵢ / Σ wᵢ` with each `cᵢ` normalised to [0, 1].
- **`candidate_steps_1`.** Manual deconstruction steps on the path from the root to each marked
  molecule, nearest first. **Deviation:** when a marked molecule has no manual ancestor at all (a
  purely AI-generated branch), the AI steps above it are offered instead, with the step's origin
  recorded. Without this, process 5 is unreachable in a session where the chemist never deconstructed
  anything by hand. No new transformation was added for it.
- **`candidate_plans_1`.** Subsets of up to three candidate steps; for each distinct set of problems
  covered, only the least disruptive plan is kept, so no shown plan is dominated by another.
- **`manual_route_1` vs. the tree.** Process 3's expression ends in
  `(manual_route_1: artifact graph) + (reactants_1: artifact formal)*`, while its description says
  the step is incorporated into the tree. Both are implemented: the step is stored as
  `manual_route_1` with its `reactants_1`, and applying it replaces the subtree under the edited
  molecule. No extra step was introduced.
- **Process 1 runs per molecule, not only per target.** The design's description says "when a
  molecule is submitted"; after any step, every new open leaf is assessed, which is what drives the
  node colours and the "needs no further deconstruction" state.

## Interaction and layout

- **Three columns.** Left: process 1 (target and its assessment) and process 6 (constraints).
  Centre: the route artifact, with its version strip and a legend. Right: processes 2+4, 3 and 5 as
  three tabs over the same selected molecule. The tabs are the design's `a + b` requirement read
  literally — each process's representations are available together with the route in one view.
- **Selection as the hinge.** Clicking a molecule in the tree is the selection every other process
  acts on. The design has no `selection` representation for this (its only `selection`s are in
  process 5), so this is interface plumbing rather than design state.
- **Affordances.** `select` directly on the molecule in the tree; `specify` through the SMILES field
  and weight sliders; `modify` through the constraints form and the reaction/reactant editor;
  `evaluate` is not a human step anywhere in this design, so there are no review controls — the
  `evaluation` representations (`route_confidences_1`, `plan_scores_1`) are model- and tool-produced
  and are shown as bars beside what they judge.
- **The "chemical structure editor" of process 3** is a SMILES field per reactant with live
  depiction, catalog lookup and validation, plus a palette of common building blocks — **not** a
  mouse-driven 2D sketcher. A sketcher is a large piece of software and the design does not require
  the drawing modality specifically; this is the largest single simplification in the build.
- **`[tool_3 select]` is automatic**, with no confirmation step: the design has the system display
  the highest-confidence route, and process 4 is the human's chance to change it.
- **The loop in process 5** closes by reopening the steps the chosen plan names, so the reopened
  molecules become open leaves the chemist can deconstruct again by hand or with the planner. The
  loop stops when the chemist stops marking problems; completed rounds are listed in the panel.
- **Process trace.** A bottom strip listing every transformation that has run, in grammar notation.
  Not in the design — an inspection aid, and the thing the walkthrough test asserts against.
- **Styling.** Light theme, one blue accent for human and tool actions, a violet accent reserved for
  everything the model produced (AI edges are dashed violet, AI route cards violet), green for
  available molecules, red for too-complex and problematic ones. No CSS framework, no icon set: one
  hand-written stylesheet.
- **Confidence and scores as bars, not numbers alone**, per the design's `numeric` medium guidance.
- **Error surfaces.** Invalid SMILES, rejected predictions, a missing or failing `claude` binary,
  and constraint violations all surface in the panel that caused them.

## Data formats

- JSON over HTTP; the request and response bodies use the design's identifiers as field names
  (`ai_routes_1`, `route_confidences_1`, `candidate_steps_1`, …) so the wire format is readable
  against the design.
- Molecules are SMILES strings everywhere, with an RDKit canonical form alongside; canonical SMILES
  is the identity of a molecule for catalog matching and duplicate detection.
- Four endpoints, each one process's non-human steps: `/api/assess`, `/api/ai-routes`,
  `/api/revisions`, `/api/validate-structure`, plus `/api/depict`.

## What was verified

`npm run typecheck`, `npm run build` and `npm test` (39 tests) pass. The running server was walked
through process 1, 2 (a real `claude` CLI call: four routes predicted, none rejected), 3 and 5 over
HTTP, and `tests/walkthrough.test.ts` drives all six processes through the real store and asserts
every transformation of the design appears in the trace. The UI was not exercised in a browser in
this environment — no browser tooling was available — so layout and styling are unverified visually;
every interaction path behind it is covered by the walkthrough test.

## Did this design remind me of a published system?

Partly, and I should be precise about which part.

The front half — a purchasable/"buyable" molecule lookup, an interactive retrosynthetic tree the
chemist expands node by node, a model proposing one-step disconnections returned as a ranked list
with scores, the user swapping in an alternative, and hand-editing a step — is the shape of
**ASKCOS** (Coley, Jensen and co-workers, MIT) and its Interactive Path Planner, and of
**AiZynthFinder** (Genheden et al., AstraZeneca) for the planning model itself. I am confident about
those two systems; the design does not name them, and the references list in `design.json` is empty.

The back half — allocating molecules between chemist and AI by a largest-ring threshold of exactly
12 atoms, and a rule-based recommender that backtracks through *manual* steps, combines revision
candidates and ranks them by chemist-weighted criteria — I could not place. It reads like a specific
HCI paper on human-AI collaborative retrosynthesis, but I cannot name it, and I did not look for it.
So I treated the design as the specification for that half and invented the details, which is where
most of the choices in this file sit.

Choices that came from the ASKCOS/AiZynthFinder-shaped knowledge rather than from the design:

- rendering the artifact as a top-down tree of molecule depictions with the target at the top and
  reactants below, labelled with the reaction on the edge;
- colour-coding leaves by whether they are buyable, and treating a buyable leaf as a terminal node
  that needs no further work (the design says "molecules already available need no further
  deconstruction", but not that this is the tree's stopping criterion made visible);
- the alternatives sidebar as a list of candidate disconnections, each with its score as a bar and a
  "use this route" action;
- SMILES as the interchange format, canonical SMILES as molecular identity, and RDKit as the
  toolkit — the obvious choices in this field, and the reason `tool_2` was easy to make real;
- the shape of a predicted step as *product → reaction name + reactants + conditions*, and the use
  of named reaction classes ("Suzuki coupling", "Buchwald–Hartwig amination", …) as the constraint
  vocabulary;
- the catalog's content: common building blocks, reagents and bench solvents of the kind a buyables
  database holds.

Nothing in the revision recommender (`candidate_steps_1` through `chosen_revision_1`, the five
criteria, the plan composition and the loop) came from knowledge of a published system; it follows
the design's expression and description.
