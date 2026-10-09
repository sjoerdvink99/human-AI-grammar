# System X — Idea Map Explorer

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar, five processes). A structured brief is expanded
by a model into branches → ideas → details, drawn as a mind map. Nodes can be expanded, built on with
your own ideas, or explored as variants; the least-developed branches can be regenerated as alternatives.

## Run

Requires Node 20+ and the Claude Code CLI (`claude`) logged in. No API key is needed.

```bash
npm install
npm run dev          # server on :3001, Vite UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Environment: `CLAUDE_MODEL` (default `haiku`), `MODEL_CONCURRENCY` (default 4), `MODEL_TIMEOUT_MS`, `PORT`.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Layout of the code

| Path | Contents |
|---|---|
| `shared/types.ts` | typed representations (r1, r11, r30, trees, selections) and model-output schemas |
| `shared/compose.ts` | `[tool compose]` steps that build prompts (r3, r5, r12, r18, r23, r25, r31) |
| `shared/graph.ts` | `[tool compose]` graph steps, `[tool select]` (r22), tree layout for `[tool translate]` |
| `server/model.ts` | `callModel()` — the single provider boundary (spawns `claude -p --output-format json`) |
| `server/ops.ts` | every `[model …]` operation |
| `server/index.ts` | HTTP routes, one per model operation |
| `web/src/*` | React UI; `TreeSvg.tsx` draws visuals, `App.tsx` orchestrates the processes |

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 | `[model expand]~` r1 → r2* | `ops.expandBrief`, `POST /api/p1/expand` |
| 1 | `[tool compose]` → r3* | `composeIdeaPrompts` |
| 1 | `[model generate]~` → r4* | `ops.generateIdeas`, `POST /api/p1/ideas` (one call per branch) |
| 1 | `[tool compose]` → r5* | `composeDetailPrompts` |
| 1 | `[model generate]~` → r6* | `ops.generateDetails`, `POST /api/p1/details` (one call per branch) |
| 1 | `[tool compose]` → r7* | `composeTrees` |
| 1 | `[tool translate]` → r8 | `layoutMap` + `<TreeSvg>` in `App.tsx` |
| 1 | `[human modify]` → r1 (loop) | `<BriefForm>` "Regenerate map from brief"; earlier rounds in the *Rounds* list |
| 2 | `[human select]` → r9 + r10 | click a map node → `selectNode` |
| 2 | `[human specify]` → r11 | `<NodePanel>` *Expand* tab |
| 2 | `[tool compose]` → r12 | `composeExpandPrompt` |
| 2 | `[model generate]~` → r13* | `ops.generateChildren`, `POST /api/p2/expand-node` |
| 2 | `[tool compose]` → r14 | `attachChildren` |
| 2 | `[tool translate]` → r15 | map re-render, new nodes highlighted |
| 3 | `[human select]` → r16 | click a node in an already-expanded branch |
| 3 | `[human specify]` → r17 | `<NodePanel>` *Add my idea* tab |
| 3 | `[tool compose]` → r18 | `composeBuildOnPrompt` |
| 3 | `[model generate]~` → r19* | `ops.buildOnUserIdea`, `POST /api/p3/build-on` |
| 3 | `[tool compose]` → r20 | `attachUserIdea` |
| 3 | `[tool translate]` → r21 | map re-render |
| 4 | `[tool select]` → r22* | `selectBranchesForAlternatives` (least-developed ≤3 branches) |
| 4 | `[tool compose]` → r23* | `composeAltIdeaPrompts` |
| 4 | `[model generate]~` → r24* | `ops.generateIdeas(alt=true)`, `POST /api/p4/alt-ideas` |
| 4 | `[tool compose]` → r25* | `composeDetailPrompts` |
| 4 | `[model generate]~` → r26* | `ops.generateDetails`, `POST /api/p1/details` |
| 4 | `[tool compose]` → r27* | `composeTrees` |
| 4 | `[tool translate]` → r28* | `<Gallery>` "Alternative takes" |
| 4 | `[human select]` → r29 | *Select* on a card → `<PinnedView>` beside the map |
| 5 | `[human select]` → r9_2 + r10_2 | click a map node |
| 5 | `[human specify]` → r30 | `<NodePanel>` *Variants* tab |
| 5 | `[tool compose]` → r31 | `composeVariantsPrompt` |
| 5 | `[model generate]~` → r26_2* | `ops.generateVariants`, `POST /api/p5/variants` |
| 5 | `[tool compose]` → r32* | `composeVariantTrees` |
| 5 | `[tool translate]` → r33* | `<Gallery>` "Variants for …" |

The original design is kept in `design.json`; the plan is in `PLAN.md`; the decisions the design left
open are in `NOTES.md`.
