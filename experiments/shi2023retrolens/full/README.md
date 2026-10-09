# System X — interactive retrosynthetic route construction

![Screenshot of the rebuilt app](screenshot.webp)

A chemist builds a multi-step retrosynthetic tree by hand, hands molecules the AI planner can
handle to the model, explores the alternatives it predicts, and asks a rule-based recommender which
parts of a problematic route to redo.

The application is an implementation of the Human-AI grammar design in [`design.json`](design.json).
Six processes, seventeen representations; nothing in the code exists that the design does not name,
and the identifiers in the design are the names used in the code.

## Running it

```bash
npm install
npm run dev          # Vite on :5173, API on :8787
```

or, as one server:

```bash
npm start            # builds the client and serves it from :8787
```

`npm test` runs the suite, `npm run typecheck` the type checker.

Model calls go through the locally installed **Claude Code CLI** (`claude -p --output-format json`),
spawned with `CLAUDECODE` removed from the environment, so no API key is needed. Everything about
that lives in one function, `callModel()` in [`server/provider.ts`](server/provider.ts) — replace it
to use a different provider. `SYSTEMX_MODEL` (default `sonnet`), `SYSTEMX_CLAUDE_BIN` and
`SYSTEMX_MODEL_TIMEOUT_MS` configure it.

Cheminformatics is real: [`@rdkit/rdkit`](https://www.npmjs.com/package/@rdkit/rdkit) parses and
depicts molecules, and ring perception runs over the molecule graph in
[`server/tools/cheminformatics.ts`](server/tools/cheminformatics.ts). The "purchasable molecule
database" is a bundled catalog of 129 building blocks matched on canonical SMILES.

## Using it

1. **Submit a target molecule** in the left column. The catalog is checked, the largest ring
   measured, and the deconstruction allocated to you or to the planner.
2. **Click a molecule** in the tree. The right column acts on the selection.
3. **AI routes** tab — predict alternative routes, see them with their confidences, swap the one in
   the tree for another.
4. **Manual step** tab — enter the reaction and draw its reactants; the subtree below the molecule
   is replaced.
5. **Revise** tab — mark problematic molecules, weight the criteria, and apply one of the ranked
   revision plans. The route returns to a state you can keep working on, and every earlier version
   stays in the version strip above the tree.
6. **Route constraints** on the left can be changed at any time; they guide and constrain every
   later prediction.

The **process trace** along the bottom lists each transformation as it runs, in grammar notation.

## Where each transformation lives

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Assess molecule and allocate deconstruction | `[tool_1 match]` | `matchAvailability()` — [`server/tools/availability.ts`](server/tools/availability.ts) |
| 1 | `[tool_2 extract]` | `largestRing()`, `ringSizes()` — [`server/tools/cheminformatics.ts`](server/tools/cheminformatics.ts) |
| 1 | `[tool_3 assign]` | `assignDeconstruction()` — [`server/tools/allocation.ts`](server/tools/allocation.ts) |
| 1 (whole process) | — | `assessMolecule()`, `POST /api/assess`, `store.submitProduct()` / `store.assessOpenLeaves()` |
| 2 Generate AI-assisted retrosynthetic route | `[model generate]~` | `generateAiRoutes()` — [`server/model/routePlanner.ts`](server/model/routePlanner.ts), through `callModel()` |
| 2 | `[tool_3 select]` | `selectHighestConfidence()` + `graftAiRoute()` — [`server/tools/allocation.ts`](server/tools/allocation.ts), [`shared/route.ts`](shared/route.ts) |
| 2 (UI) | — | [`src/components/AlternativesSidebar.tsx`](src/components/AlternativesSidebar.tsx), `store.generateAiRoutes()` |
| 3 Manually deconstruct molecule | `[human decompose]` | [`src/components/ManualDeconstruction.tsx`](src/components/ManualDeconstruction.tsx) + `applyManualRoute()` — [`shared/route.ts`](shared/route.ts) |
| 4 Explore alternative AI-generated routes | `[human select]` | `RouteCard` in [`src/components/AlternativesSidebar.tsx`](src/components/AlternativesSidebar.tsx), `store.selectAlternativeRoute()` |
| 5 AI-assisted revision | `[human select]` (mark) | `store.markProblematic()`, tree + [`src/components/RevisionPanel.tsx`](src/components/RevisionPanel.tsx) |
| 5 | `[human specify]` | weight sliders — `store.setRankingWeight()` |
| 5 | `[tool_3 extract]` | `extractCandidateSteps()` — [`server/tools/revision.ts`](server/tools/revision.ts) |
| 5 | `[tool_3 compose]` | `composeCandidatePlans()` — same file |
| 5 | `[tool_3 evaluate]` | `evaluatePlans()` — same file |
| 5 | `[tool_3 rank]` | `rankPlans()` — same file |
| 5 | `[human select]` (plan) | `store.chooseRevision()` |
| 5 | `[human modify]` (loop back to `route_2`) | `store.applyChosenRevision()` + `applyRevision()` — [`shared/route.ts`](shared/route.ts) |
| 6 Reconfigure retrosynthetic constraints | `[human modify]` | [`src/components/ConstraintsPanel.tsx`](src/components/ConstraintsPanel.tsx), `store.updateConstraints()` |

Representations are declared once, in [`shared/types.ts`](shared/types.ts), each named after its
design identifier; their live values are fields of the store in
[`src/state/store.ts`](src/state/store.ts). `route_1`, `route_2` and `route_3` are entries of
`routeHistory`, so earlier versions can be compared and reverted to.

`route_constraints_1` is not only put in the prompt: it is enforced in `validateRoute()` where
`ai_routes_1` is produced, and predictions that break it are dropped with a reason shown in the UI.

## Tests

- `tests/tools.test.ts` — ring perception, catalog matching, the allocation rule and its threshold,
  route grafting, and the four revision tool steps.
- `tests/routePlanner.test.ts` — validation of model output against `route_constraints_1`, with
  recorded replies rather than live model calls.
- `tests/walkthrough.test.ts` — one pass through all six processes against the real store, asserting
  that every transformation of the design appears in the trace.
