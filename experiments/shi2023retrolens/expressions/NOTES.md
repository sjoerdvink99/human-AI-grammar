# NOTES — what the design did not determine

`design.json` gave six validated expressions, the connections between them, and nothing else: no
name beyond "System X", no goal, no description, no per-process description, no `representations`
block, no references, no images. Everything below was my choice.

## Domain reading

- **What the system is about.** The identifiers (`product`, `reactants`, `largest_ring`,
  `availability`, `route`, `problematic_molecules`) read as retro-style **route planning**: break a
  target down into purchasable precursors. I built that: a workbench where a target is triaged, a
  model proposes route graphs, and the user revises them.
- **`product_1` is `formal`**, so I made it a structure string in SMILES-like syntax, shown in a
  monospace field. Nothing else in the design says what the string is.
- **The app makes no chemical claims.** Strings are opaque; the catalog, ring metric and revision
  "templates" are deterministic string/graph stand-ins, so every tool step is real code with real
  outputs without the app pretending to domain validity. Documented in the README too.

## Representations (all contents inferred)

- `availability_1`: `in_stock | not_in_stock`, from a 24-entry stand-in catalog
  (`server/catalog.json`). The design does not say what is matched against what.
- `largest_ring_1`: integer. I count atom tokens between matching ring-closure digits in the
  string — an approximation, not ring perception. Shown as a number plus a small bar (the grammar
  asks for `numeric` to be values/bars, not raw arrays); the individual ring sizes are a caption.
- `ai_eligibility_1`: I chose a three-value set — `eligible`, `ineligible`, `already_available` —
  because the two inputs the design feeds into the assign step (availability and ring size) imply
  two different reasons not to plan. Thresholds: ring > 8 → ineligible; already in catalog →
  `already_available`. Arbitrary, centralised in `ELIGIBILITY_RULES`.
- `route_*`: a tree of `{id, structure, role, availability}` nodes plus `{productId, reactantIds,
  label}` steps. `route_1` is the seed: the target node alone, no steps.
- `route_constraints_1`: `{maxSteps, maxBranching, requireAvailableLeaves, avoidMotifs[], notes,
  candidateCount}`. The design says only "instruction record"; I picked fields that are both
  promptable and checkable in code.
- `ranking_preferences_1`: `{weights:{feasibility, availability, brevity}, strategy}` with four
  preset strategies. Again entirely invented.
- `candidate_steps_1` / `candidate_plans_1`: a step is one template applied to one selected node; a
  plan is one step per selected node (cartesian product, capped at 24). The design distinguishes
  extract from compose, so this is the smallest reading that makes compose do real work.
- `plan_scores_1`: weighted sum of template prior, fraction of new leaves in the catalog, and a
  brevity term. `chosen_revision_1` is one plan.

## Model step

- **Provider**: the local `claude` CLI, `claude -p <prompt> --append-system-prompt <system>
  --output-format json`, spawned with `CLAUDECODE`, `CLAUDE_CODE_SSE_PORT` and
  `CLAUDE_CODE_ENTRYPOINT` deleted from the child environment. One function, `callModel()` in
  `server/provider.js`; `MODEL_PROVIDER=mock` swaps in a deterministic provider used by tests.
- **Structured output**: the CLI has no schema mode available here, so the prompt states a JSON
  schema, `extractJson()` pulls the first balanced JSON value out of the reply (fence-tolerant), and
  `validateCandidate()` enforces the schema in code. Invalid candidates are dropped and shown in a
  "rejected by validation" list rather than silently discarded.
- **Prompt contents**: only the four representations in the preceding state — `product_1`,
  `ai_eligibility_1`, `route_1`, `route_constraints_1` — serialised as JSON under labelled headings,
  plus the output schema. One prompt for the one model operation. The system prompt frames the task
  as abstract graph proposal and asks for structural labels only.
- **Constraint enforcement**: `maxSteps`, `maxBranching`, `avoidMotifs` and `requireAvailableLeaves`
  are re-checked in `validateCandidate` after generation, not merely stated in the prompt, plus
  cycle/reachability/target checks the prompt does not mention. `ai_eligibility_1 != eligible`
  returns 409 before any model call.
- `route_confidences_1` comes from the model's own `confidence` field, clamped to [0, 1] — the
  design makes it an evaluation produced in the same step, so there was nowhere else to get it.

## Interaction details

- **Layout**: three columns. Left rail = flows that set up state (1 Target, 6 Constraints,
  3 Manual) as tabs; centre = the route canvas, which owns the route artifact; right rail =
  2/4 Candidates, 5 Revise, and a transformation log, as tabs. Nothing in the design implies a
  layout; I chose "artifact in the middle, instructions left, model output right".
- **Selection on the medium**: `problematic_molecules_1` is selected by clicking nodes in the SVG
  canvas (keyboard-accessible, `role=checkbox`), not from a list, because the grammar asks for
  `select` to act on the medium itself. Clicking a node also switches the right rail to Revise.
- **Graph rendering**: hand-written layered SVG (depth from the target decides the row, rows
  centred, cubic edges, arrowheads). No graph library.
- **Collections**: `ai_routes_1`* is a vertical gallery of compact route views, each with its
  confidence bar; `ranked_plans_1`* is a ranked list with score and component breakdown.
- **The loop** (process 5 ends in `route_2`): applying a revision increments a round counter and
  pushes a kept version. `VersionRail` lists `route_1`, `route_2·r0…rN`, `route_3`; each entry can
  be reverted to or opened side by side with the current route in a split canvas.
- **Process 6**: saving constraints creates `route_constraints_2` (and 3, 4 … on further edits); the
  button is labelled with the version it will create, and later generate calls use the newest.
- **Process 3** is reachable at all times and is the only route path offered when eligibility is not
  `eligible`. The design gives no trigger for it, so I made it always-available rather than
  eligibility-gated.
- **Process 4** can confirm either a candidate from the gallery or the current `route_2`, since the
  design's process 4 starts from `route_2 + ai_routes_1*`.
- Styling: system fonts, light/dark via `prefers-color-scheme`, one accent colour, grammar
  identifiers shown in `<code>` throughout so the running app is traceable to the design.

## Data formats and stack

- **Stack**: Vite + React 18 + TypeScript client; Express (plain ESM JS) server; no database, no
  persistence — state lives in one `useReducer` store whose fields are named after the identifiers,
  version suffixes included. State is lost on reload; the design says nothing about persistence and
  a single-session workbench seemed the honest default.
- **Transport**: JSON over `fetch`, one POST endpoint per non-human transformation, request and
  response keys named after the identifiers (`product_1`, `route_2`, `ranked_plans_1`, …).
- **Tests**: `node:test` over the tool chain, candidate validation, prompt construction and the
  mock-provider round trip (12 tests). No client test runner was added; the client was smoke-checked
  by server-rendering `App` and `RouteView` and by driving all API endpoints with real CLI calls.
- **Libraries**: only React, Express, Vite, TypeScript, concurrently. No chart, graph, form,
  state-management or validation library.

## Verification

- `npm test` — 12/12 pass. `npm run typecheck` / `npm run build` — clean.
- Walked each process against the running server: triage returned
  `not_in_stock / ring 6 / eligible`; `[model generate]~` returned two valid candidates via the
  CLI (~10 s, 0 rejected) and `[tool_3 select]` picked the 0.85 one; the process-5 chain produced
  4 candidate steps → 4 plans → scores → ranking, and applying the top plan added a step producing
  the selected node. Process 3, 4, 6 and the loop/revert controls were exercised through the code
  paths and server-rendered views, not through a scripted browser session — no browser automation
  was available in this run, so the human-side clicks are verified by construction and rendering,
  not by a recorded interaction.

## Deviations from the design

None in structure: no step was added or removed, and the expressions as given parse and are
implemented one-to-one. Two additions are outside the grammar and purely for the experiment: the
version rail (the design's loop requires earlier rounds to stay available) and the transformation
log (a trace of which step fired, for walking through the system).

## Did this remind me of a published system?

Yes — the shape is that of **computer-aided synthesis planning tools**, and most specifically the
interactive-retrosynthesis family: **ASKCOS** (MIT) and **IBM RXN / RoboRXN**, with the
human-in-the-loop route-editing part closest to ASKCOS's interactive path planner and to
**AiZynthFinder**'s route trees. The triage-then-plan structure also echoes how those systems gate
on building-block availability.

What came from that knowledge rather than from the design:

- Reading `product_1` as a SMILES-like string and the route as a retro **tree** rooted at the
  target, with steps pointing from reactants up to the product.
- The idea of a **building-block catalog** as the thing `[tool_1 match]` matches against, and of
  "leaves must be purchasable" as a constraint worth offering — that is the standard stopping
  criterion in those systems, not something the design states.
- Showing per-candidate **confidence** beside each route, and letting a cheap scorer rank
  alternatives for a selected node — borrowed from how those planners present ranked one-step
  suggestions for an expanded node.
- `largest_ring_1` as a complexity/scope gate: real planners do exclude targets outside their
  template scope, which is why I turned the design's ring number into an eligibility threshold
  rather than, say, a display-only metric.
- Terms like "precursor", "leaf", "intermediate", "in stock" in the node labels.

What did **not** come from that knowledge: all layout, the three-column arrangement, the version
rail, the constraint and preference record fields, the scoring formula, the template set, the
eligibility value names and thresholds, the API shape, and the decision to keep structure strings
opaque instead of integrating any chemistry toolkit.
