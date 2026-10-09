# Idea Map (System X)

An AI-assisted idea-map explorer built from the Human-AI grammar design in `design.json`.
You type a topic, a model proposes first branches, and the map grows through model expansions, model-generated
children, and your own nodes, which get a relevance score. You can export the whole map or a selection as an image,
and pull nodes into an editable notes list.

![screenshot](docs/screenshot.png)

## Run

Requires Node 20+ and a logged-in `claude` CLI (Claude Code) on `PATH`.

```bash
npm install
npm run dev          # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

Useful environment variables: `MODEL_1`, `MODEL_2` (a `--model` value for each model role), `MODEL_TIMEOUT_MS`,
`CLAUDE_BIN`, and `PORT`.

```bash
npm run typecheck && npm test
```

## Model provider

Every model step goes through `callModel()` in `server/llm.ts`. It spawns
`claude -p --output-format json --tools "" --system-prompt … --json-schema …` with `CLAUDECODE` removed from the
environment, reads `structured_output`, and validates it with zod. To change provider, replace the body of that one
function.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 | `(r1)` topic | `TopicPanel` textarea — `src/panels/TopicPanel.tsx` |
| 1 | `[tool_1 compose]` r1 → r2 | `composeInitialPrompt` — `server/prompts.ts` |
| 1 | `[model_1 generate]~` → r3* | `POST /api/generate` — `server/index.ts` → `callModel` |
| 1 | `[tool_1 compose]` r3* → r4 | `composeGraph` — `shared/tools.ts` |
| 2 | `[human specify]` r5 strategy | strategy buttons — `src/panels/ExpandPanel.tsx` |
| 2 | `[tool_1 compose]` → r6 | `composeExpandPrompt` — `server/prompts.ts` |
| 2 | `[model_1 generate]~` → r7 | `POST /api/expand` |
| 2 | `[tool_1 modify]` r4 (loop) | `applyExpansion` — `shared/tools.ts`; the "Expand again" button |
| 3 | `[human specify]` r8 kind, `[human generate]` r9 | kind buttons and form — `src/panels/ManualPanel.tsx` |
| 3 | `[tool_1 modify]` | `addManualNode` — `shared/tools.ts` |
| 4 | `[human select]` r10 | click a node — `src/GraphView.tsx` |
| 4 | `[human specify]` r11 count | number input and slider — `src/panels/NodePanel.tsx` |
| 4 | `[tool_1 compose]` r12, `[model_1 generate]~` r13 | `composeChildrenPrompt`, `POST /api/children` |
| 4 | `[tool_1 modify]` | `applyChildren` |
| 5 | `[human select]` r14, `[human specify]` r15 relation, `[human generate]` r16 | the "Attach your own idea" form in `NodePanel.tsx` |
| 5 | `[model_2 translate]` → r17* vectors | `composeVectorPrompt`, `POST /api/vectors` (model_2 system prompt) |
| 5 | `[tool_2 evaluate]` → r18 | `cosine` — `shared/tools.ts` |
| 5 | `[tool_1 modify]` | `attachScoredNode` |
| 6 | `[human specify]` r19 format, `[tool_1 translate]` → r20 | `ExportPanel.tsx`, `renderGraphImage` — `src/GraphView.tsx` |
| 7 | `[human select]` r21, `[tool_1 extract]` → r22, `[tool_1 translate]` → r23 | "Select branch" / shift-click, `extractSubgraph`, `renderGraphImage` |
| 8 | `[human select]` r24, `[tool_1 extract]` → r25 | "Extract to notes" button, `extractNodeRecord` |
| 9 | `[human modify]` r25_1 → r25_2 | editable note cards — `src/panels/NotesPanel.tsx` |
