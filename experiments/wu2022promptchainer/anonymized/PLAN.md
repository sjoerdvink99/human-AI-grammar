# PLAN — System X

The design has no goal, description, or representation descriptions. Only the
structure of the eleven processes is given. Taken together, they describe a **visual
LLM-chain builder**:

- **Processes 1–5** cover authoring and running a chain: decompose a task, compose a graph, write node prompts, unit-test a node, run the chain, and edit an intermediate output and re-run.
- **Processes 6–11** are concrete chain *patterns*: classify, generate, split, extract, call an API, filter, human-select, expand, join, and format.

Following the skill's defaults, the app ships them as ready-to-run example chains in the same editor. Every one of their steps is a node type that the executor runs.

Recommended defaults (taken without waiting, per the experiment instructions):

| Open choice | Default |
| --- | --- |
| Stack | Node 20, zero-dependency `http` server (`server/`), vanilla JS + SVG front end (`public/`) |
| Model provider | `claude -p --output-format json` with `CLAUDECODE` unset, behind `callModel()` in `server/model.js` |
| model_1 vs model_2 | separate role configs in `server/model.js` (model_2 = strict judge/classifier system prompt, `haiku` model) |
| tool_3 (external API) | deterministic local "country facts" database (`server/countries.js`) |
| Persistence | chains in browser `localStorage`, run history in memory on the server and in the page |
| Layout | left: Plan + templates; centre: node-link canvas; right: node inspector + unit test; bottom: run panel |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 | instruction language | overall task description | `public/app.js` `state.plan.task` |
| r2* | instruction language* | subtask list written by the human | `state.plan.subtasks` |
| r3 (r3_1→r3_2) | artifact graph | chain: nodes {id,type,label,config,ports} + edges | `state.chain` |
| r4 | instruction language | prompt template of a model node, with `{{vars}}` | `node.config.prompt` |
| r5 | artifact record | extracted variables `{vars:[...]}` | `server/chain.js extractVariables` |
| r6 | artifact language | test input values for a node | `state.test.inputs` |
| r7 | instruction language | filled prompt | `composePrompt` |
| r8 | artifact language | test output | test history entry `.output` |
| r9 | evaluation language | human rating + note on test output | test history entry `.evaluation` |
| r10 | instruction language | chain input text | run panel input |
| r11 | artifact language | final chain output | `run.final` |
| r12 | artifact record | per-node run trace | `run.outputs` |
| r13 (r13_1→r13_2) | artifact language | an intermediate node output, editable | trace editor |
| r14 | evaluation language | human note on a run | `run.evaluation` |
| r15/r16 | artifact language / record | final output + trace of re-run | new run object |
| r17–r51 | per template | see `server/templates.js` comments | |

## Transformations

| Process | Step | Code |
| --- | --- | --- |
| 1 | human decompose | Plan panel: subtask list editor (`renderPlan`) |
| 1 | human compose | "Compose chain" with per-subtask node type → `composeChainFromPlan` |
| 2 | human specify | inspector prompt editor |
| 2 | tool_1 extract | `extractVariables` (server `/api/extract` + identical client fn) |
| 2 | tool_1 modify | `applyPorts` updates node input ports → r3_2 |
| 3 | tool_1 compose | `composePrompt` |
| 3 | model_1 generate~ | `/api/test-node` → `runModelNode` → `callModel` |
| 3 | human evaluate | 👍/👎 + note on each test result |
| 3 | human modify | edit test inputs → "Run test again" (loop, history kept) |
| 4 | tool_1 execute | `/api/runs` → `executeChain` |
| 4 | human evaluate | run note/rating |
| 5 | human modify | edit a node output in the trace |
| 5 | tool_1 execute | "Re-run downstream" → `executeChain` with `overrides` + cached upstream |
| 6–11 | model assign / generate / extract / expand | `llm` node modes classify / generate / extract / expand |
| 6–11 | tool decompose | `split` node |
| 7 | tool_2 translate | `toQuery` node |
| 7 | tool_3 execute | `api` node (local country DB) |
| 6–11 | tool compose | `join` node |
| 8,10 | tool select | `filter` node |
| 11 | human select | `humanSelect` node (run pauses for a pick) |
| 11 | tool_2 modify | `format` node |

No images in the design.
