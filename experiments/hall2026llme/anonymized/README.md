# Analogy Studio

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in `design.json` ("System X").
Give it a **concept** (r1) and an **audience** (r2). It writes an overview, generates
analogy candidates with critiques, lets you rate and refine each candidate, collects the
ones you keep, and composes a final explainer rendered as a poster.

## Run

Requirements: Node 20+ and a logged-in [Claude Code](https://claude.com/claude-code) CLI (`claude`) on `PATH`.

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:8787
```

Optional env vars: `CLAUDE_MODEL` (passed to `claude --model`), `MODEL_TIMEOUT_MS` (default 180000), `PORT`.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Model provider

Every model step goes through `callModel(prompt)` in `server/provider.ts`. It runs
`claude -p --output-format json --tools ""` with the `CLAUDECODE` environment variable removed,
in an empty temp directory, and returns the `result` field. Replace that one function to switch
providers. `callJSON` in `server/model.ts` extracts and validates JSON with zod and retries once.

## Design → code map

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `(r1 + r2) -> [model generate]~ -> r3` | `generateOverview` in `server/model.ts`, `POST /api/overview`, "Generate overview" button |
| 1 | `-> [human evaluate] -> r4` | "Your critique of the overview" textarea (`src/App.tsx`) |
| 1 | `-> [human specify] -> r5` | "Your instruction / notes" textarea (`src/App.tsx`) |
| 2 | `(r1 + r2) -> [model generate]~ -> r6* + r7*` | `generateCandidates` in `server/model.ts`, `POST /api/candidates`, `toCandidates` in `src/tools.ts` |
| 3 | `[tool select] -> r8 + r9 + r10` | `selectNextCandidate` in `src/tools.ts`, "Review next candidate" button |
| 3 | `[human evaluate] -> r11` | 1–5 star rating in the review card |
| 3 | `[human specify] -> r12` | "Instruction for revision" textarea |
| 3 | `[tool compose] -> r10_2 + r13` | `composeRefinement` in `src/tools.ts` |
| 3 | `[model modify]~ -> r10` (loop) | `refineAnalogy` in `server/model.ts`, `POST /api/refine`, "Refine / Refine again"; every round is kept as a version |
| 3 | `[human select] -> r14` | version radio list + "Keep vN" button (`recordToText` gives r14) |
| 3 | `[tool compose] -> r15*` | `addToKept` in `src/tools.ts` |
| 4 | `(r3 + r15*) -> [model compose]~ -> r16` | `composeExplainer` in `server/model.ts`, `POST /api/explainer` |
| 4 | `[tool compose] -> r17` | `renderPoster` in `src/tools.ts` (SVG, PNG export in the UI) |

Identifiers are shown as small tags (`r1`, `r10`, …) next to each element in the UI.
State lives in `src/state.ts` and is persisted to `localStorage`; "Export session" downloads it as JSON.

`docs/example-poster.png` is a poster (r17) produced during the end-to-end test.
