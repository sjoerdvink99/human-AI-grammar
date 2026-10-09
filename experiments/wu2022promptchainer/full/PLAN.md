# PLAN — System X (visual prompt-chain authoring tool)

The design has 11 processes. Processes 1–5 are the authoring and debugging flows of the
tool (tool_1). Processes 6–11 are example chains that ship with the tool and run inside it.
The design lists no references and no images.

## Stack (empty repo → proposed and accepted default)

- **Backend:** Node 20 with plain `node:http` and no dependencies (`server.mjs`). It serves the static UI,
  persists chains as JSON, runs chains, and calls the model.
- **Frontend:** vanilla ES modules (`public/`) with a custom node-link canvas (HTML nodes + SVG edges).
  There is no build step.
- **Shared logic:** `public/shared/chain.mjs` holds template placeholders, handle sync and graph utilities. The browser and the server both import it.
- **Model provider:** one function, `callModel()` in `server/model.mjs`. It runs `claude -p --output-format json --tools ""`
  with `CLAUDECODE` removed from the environment. You can swap the provider by replacing this one function.
- **Tests:** `node --test` with a fake provider.

## Representations

| identifier | type | contents | file |
|---|---|---|---|
| application_goal | `string` | designer's idea | `public/app.js` (state.plan.goal), persisted on the chain as `chain.plan.goal` |
| subtasks | `string[]` | steps of the idea | `chain.plan.subtasks` |
| chain | `{nodes[], edges[]}` graph | nodes: input, output, placeholder, llm, toxicity, filter, js, api, human_select | `public/shared/chain.mjs`, `data/chains.json` |
| node_prompt | `string` | `{{placeholder}}` template on an llm node | `node.prompt` |
| input_handles | `string[]` record | names extracted from `{{…}}` | `extractHandles()` in `shared/chain.mjs` |
| test_input | `Record<handle,string>` | sample values for one node | test panel (`public/app.js`) |
| filled_prompt | `string` | template with test input filled in | `fillTemplate()` |
| test_output | `string \| string[]` | model output | test round |
| node_feedback | `{verdict, note}` | designer judgement per test round | `node.testHistory[]` |
| chain_input | `string` | run input | run panel |
| chain_output | value | the values of the output nodes that ran | run result |
| execution_trace | `TraceEntry[]` | per node: inputs, output, status, ms, log | `server/engine.mjs` |
| intermediate_output | value | the output of one node in the trace (also shown on the canvas node) | trace entry |
| chain_feedback | `{note, suspectNodeId}` | judgement of the run | run record (`data/runs.json`) |
| downstream_output / downstream_trace | same as above | the result of rerunning from an edited output | resumed run |
| example representations (artist_question … story) | strings / arrays / records / categorical labels | the values that flow through the example chains | `examples/*.json` |

## Transformations

| process | step | implementation |
|---|---|---|
| 1 | human decompose | Plan panel: goal textarea → editable subtask list |
| 1 | human compose | "Compose chain" button: input → one placeholder per subtask → output; plus manual add/connect on the canvas |
| 2 | human specify | Inspector prompt editor |
| 2 | tool_1 extract | `extractHandles(prompt)` |
| 2 | tool_1 modify | `syncHandles(chain, nodeId)`: sets node.inputs and drops edges into removed handles |
| 3 | tool_1 compose | `fillTemplate()` (shown as the filled prompt) |
| 3 | model_1 generate~ | `POST /api/test-node` → `engine.runNode` → `callModel` |
| 3 | human evaluate | 👍/👎 + note per test round |
| 3 | human modify (loop) | edit prompt and press "Test again"; earlier rounds stay listed |
| 4 | tool_1 execute | `POST /api/run` (NDJSON stream) → `runChain()` |
| 4 | human evaluate | run feedback box + "suspect node" menu |
| 5 | human modify | edit any trace output, or pause at a breakpoint node and edit there |
| 5 | tool_1 execute | `runChain` with `cached` + `overrides` → only downstream nodes run; the result appears next to the original trace |
| 6–11 | model_1 assign | llm node with a `categories` list (output validated against the set) |
| 6–11 | model_1 generate~ / extract / expand | llm node (maps over list inputs, optional `samples` count for collections) |
| 8 | model_2 assign | toxicity node (separate prompt/config, labels toxic / non_toxic) |
| 8 | tool_1 select | filter node (passes value if label is in allowed set, else the branch is skipped) |
| 6,7,10,11 | tool_2 decompose/translate/compose/select/modify | js node (sandboxed `node:vm`) with presets: split list, format query, format reply, filter by labels, join, append text |
| 7 | tool_3 execute | api node: YouTube Data API if `YOUTUBE_API_KEY` is set, otherwise the iTunes Search API (no key) |
| 11 | human select | human_select node pauses the run and shows the options; the chosen one resumes the run |

## Open choices → defaults taken

- Provider: Claude Code CLI. The model comes from the `MODEL` env var (default `haiku`, for chain latency).
- Persistence: JSON files in `data/`.
- Layout: left = chains, plan and node palette; centre = canvas; right = node inspector and test panel; bottom = run, trace and debug.
- The example chatbot processes 6, 7 and 8 are branches of one "Music chatbot" chain, routed by classifier and filter nodes.
