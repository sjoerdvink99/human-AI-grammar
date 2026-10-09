# System X: a visual LLM chain builder

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, 11 processes). You decompose a goal into subtasks,
compose them into a graph of model and tool nodes, test and refine each node's prompt, run the whole
chain, and edit intermediate outputs to re-run only the downstream part. Processes 6–11 of the design
ship as example chains ("Load example chain…").

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in.

```bash
npm install
npm run dev        # API on :8787 + Vite on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

Optional: `YOUTUBE_API_KEY` (real YouTube results for the YouTube node), `MODEL_1` / `MODEL_2`
(CLI model aliases, defaults `sonnet` / `haiku`).

Checks: `npm run typecheck`, `npm test` (engine and presets with a fake model), and
`npm run e2e` (runs all example chains against the running server and the real model).

## Model provider

Every model step goes through `callModel()` in `server/model.ts`. It runs
`claude -p --output-format json --tools "" --system-prompt …` with `CLAUDECODE` removed from the
environment. To use another provider, replace that one function.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| P1 | `[human decompose]` application_goal → subtasks* | `src/components/GoalPanel.tsx` (goal box, subtask list) |
| P1 | `[human compose]` subtasks* → chain_1 | GoalPanel "→ node" + palette; wiring in `src/components/ChainCanvas.tsx` (`onConnect`) |
| P2 | `[human specify]` node_prompt | `src/components/NodeEditor.tsx` prompt field |
| P2 | `[tool_1 extract]` → input_handles | `extractHandles()` in `src/engine/handles.ts` (chips shown under the prompt) |
| P2 | `[tool_1 modify]` → chain_2 | `applyHandles()` in `src/engine/handles.ts` (on blur / "Apply to ports"; bumps `chain.version`) |
| P3 | `[tool_1 compose]` → filled_prompt | `fillPrompt()`; shown in `src/components/NodeTester.tsx` |
| P3 | `[model_1 generate]~` → test_output | NodeTester `run()` → `/api/model` → `callModel()` |
| P3 | `[human evaluate]` → node_feedback | NodeTester 👍/👎 + feedback per round |
| P3 | `[human modify]` → loop | edit the prompt and press "Test again"; earlier rounds are kept and can be restored |
| P4 | `[tool_1 execute]` → chain_output + execution_trace + intermediate_output | `executeChain()` in `src/engine/execute.ts`; `runChain()` in `src/components/RunPanel.tsx` |
| P4 | `[human evaluate]` → chain_feedback | RunPanel run rating + feedback |
| P5 | `[human modify]` intermediate_output_1 → _2 | RunPanel `TraceStep` "Edit output" |
| P5 | `[tool_1 execute]` → downstream_output + downstream_trace | `runDownstream()` in `src/engine/execute.ts` |
| P6–P11 | `[model_1 assign]` / `[model_2 assign]` | Classifier node: `runClassifier()` / `classifyOne()` in `src/engine/steps.ts` (validated against the category set) |
| P6–P11 | `[model_1 generate]~` / `extract` / `expand]~` | LLM node: `runLlm()` (one call, or one per item with "For each item of") |
| P6/7/10/11 | `[tool_2 decompose]` | Split node: `split()` |
| P8/P10 | `[tool_1 select]` / `[tool_2 select]` | Filter node: `filterItems()` |
| P7/P11 | `[tool_2 compose]` | Join node: `joinItems()` |
| P7 | `[tool_2 translate]` → youtube_query | Query node: `toQuery()` |
| P7 | `[tool_3 execute]` → youtube_matches* | YouTube node → `/api/youtube` → `server/youtube.ts` |
| P11 | `[human select]` | Human-select node → `src/components/HumanSelectDialog.tsx` (the run pauses) |
| P11 | `[tool_2 modify]` | Transform node: `transformText()` |

The example chains themselves are in `src/presets.ts`, with node names taken from the design identifiers.
