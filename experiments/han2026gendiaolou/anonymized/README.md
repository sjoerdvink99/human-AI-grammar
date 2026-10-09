# Story Illustration Studio

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` ("System X"). It is a writing-and-illustration workspace: a story (r1),
a scene graph (r2) with illustrations (r3*), a writing assistant, and an illustration studio that turns a short
edit request into a consistent prompt and SVG image variants.

## Run

Requires Node 20+ and a logged-in `claude` CLI on `PATH` (all model steps call `claude -p --output-format json`).

```bash
npm install
npm start          # builds the frontend and serves everything on http://localhost:3001
# or, for development with hot reload:
npm run dev        # API on :3001, UI on http://localhost:5173
npm run typecheck && npm test
```

Environment: `PORT`, `CLAUDE_BIN` (path to the CLI), `MODEL_1` / `MODEL_2` (optional `--model` aliases for the two model roles).
Project state is saved to `data/project.json` (created on first save; "Reset demo" restores the seed story).

## Design → code

| Process | Step | Implemented by |
|---|---|---|
| P1 | `[human select]` r4 | click a node in the scene graph — `src/components/Storyboard.tsx` |
| P1 | `[tool_1 select]` → r5 + r6 | `selectScene()` — `server/tools.ts`, `POST /api/p1/select` |
| P1 | `[model_1 generate]~` → r7 | `generateSceneCaption()` — `server/processes.ts`, `POST /api/p1/caption` |
| P2 | `[human specify]` r8 | request field + presets — `src/components/WritingAssistant.tsx` |
| P2 | `[model_1 generate]~` → r9 | `generateText()` — `POST /api/p2/generate` |
| P3 | `[human select]` r12 | focus-character chips — `src/components/Studio.tsx` |
| P3 | `[human specify]` r13 | "What should change?" field — `Studio.tsx` |
| P3 | `[model_1 match]` → r14* | `matchPassages()` (verbatim check enforced in code) — `POST /api/p3/match` |
| P3 | `[model_1 expand]~` → r15 | `expandPrompt()` — `POST /api/p3/expand` |
| P3 | `[model_1 modify]~` → r16 | `refinePrompt()` — `POST /api/p3/refine` |
| P3 | `[human select]` r17 | Subtle / Moderate / Reimagine toggle — `Studio.tsx` |
| P3 | `[tool_2 compose]` → r18 | `composeRenderRequest()` — `server/tools.ts`, `POST /api/p3/compose` |
| P3 | `[model_2 modify]~` → r19* | `renderVariants()` (illustrator config, SVG sanitised) — `POST /api/p3/render` |
| P3 | `[human modify]` loop → r13 state | "Revise request" button; rounds listed under "Rounds for this scene" |
| P4 | `[human modify]` r16 → r16_2 | editable prompt textarea — `Studio.tsx` |
| P4 | `[model_1 modify]~` → r16 | `realignPrompt()` — `POST /api/p4/realign`; versions kept |
| P5 | `[human select]` r19* → r20 | click a variant, "Use for <scene>" — `Studio.tsx` |

All model calls go through `callModel()` in `server/llm.ts`, the single provider boundary
(`model_1` and `model_2` are separate configurations there). Representation types live in `shared/types.ts`.
See `PLAN.md` for the full representation table and `NOTES.md` for every decision the design left open.
