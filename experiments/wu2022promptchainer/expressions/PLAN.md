# PLAN — System X (visual LLM chain builder)

The design has no description, representations, references or images. Read together, the processes
describe a **visual editor for chains of model calls**:

- Processes 1–5 are the authoring flows: decompose a goal into subtasks and compose them into a chain
  (P1), write a node prompt whose `{{handles}}` become input ports (P2), test one node in isolation and
  iterate on its prompt (P3), run the whole chain and review it (P4), edit an intermediate output and
  re-run only the downstream part (P5).
- Processes 6–11 are **example chains** that users build with the editor (music Q&A, music play
  request + YouTube search, a safe chatbot, ad copy from a review, vacation-photo ideas, a story
  writer). They ship as loadable presets and run through the P4 engine. Each of their steps maps to a
  node type.

## Stack (empty repository, so a minimal stack)

- Frontend: Vite + React + TypeScript, `@xyflow/react` for the node-link graph view.
- Backend: Express (TypeScript, run with `tsx`). `server/model.ts` has a single `callModel()` that
  starts `claude -p --output-format json` with `CLAUDECODE` removed from the environment. This is the
  one place to change if you swap the provider.
- The chain execution engine (`tool_1 execute`) is deterministic TS code in `src/engine/`. It runs in
  the browser so it can pause for a human node (P11 `human select`), and it calls the backend for
  model steps and for the YouTube tool.
- Persistence: localStorage (chain, test rounds, run history), plus JSON import and export.

## Representations

| id | type | contents | file |
|---|---|---|---|
| application_goal | `string` | what the user wants the app to do | src/state/store.ts |
| subtasks | `Subtask[]` {id,text,nodeId?} | the user's steps for the goal | src/state/store.ts |
| chain (v1→v2) | `Chain` {nodes,edges} | the graph; v2 has ports re-derived from prompts | src/engine/types.ts |
| node_prompt | `ChainNode.data.prompt` | a template with `{{handle}}` slots | src/engine/types.ts |
| input_handles | `InputHandles` {nodeId, handles[]} | the handles extracted from the prompt | src/engine/handles.ts |
| test_input | `Record<handle,string>` | per-handle test values | src/components/NodeTester.tsx |
| filled_prompt | `string` | the prompt with test values filled in | src/engine/handles.ts |
| test_output | `string` | the model output for the test | NodeTester |
| node_feedback | `string` + rating | the human's judgement of the test output | NodeTester (TestRound) |
| chain_input | `string` | the input to the chain's Input node | src/components/RunPanel.tsx |
| chain_output | `string` | the value(s) reaching Output nodes | src/engine/execute.ts |
| execution_trace | `Trace` {runId, steps: NodeStep[]} | per-node inputs, outputs, status, timing | src/engine/types.ts |
| intermediate_output | `NodeStep.output` | the output of one node, editable | RunPanel / TraceView |
| chain_feedback | `string` + rating | the human's judgement of a run | RunPanel |
| downstream_output / downstream_trace | `Trace` (partial) | the re-run from an edited node | execute.ts `runDownstream` |

Example-chain identifiers (P6–P11) are the values that flow along the edges of the preset chains
(`src/presets.ts`). Labels (`label categorical`) come from Classifier nodes with a fixed category
set, and the code validates them against that set.

## Transformations

| Process | step | implementation |
|---|---|---|
| P1 | human decompose | GoalPanel: goal textarea plus an editable subtask list |
| P1 | human compose | the "→ node" button on a subtask adds a node; the user wires edges in the canvas |
| P2 | human specify | NodeEditor prompt textarea |
| P2 | tool_1 extract | `extractHandles()` in src/engine/handles.ts |
| P2 | tool_1 modify | `applyHandles()` updates node ports and prunes dangling edges (chain_1→chain_2) |
| P3 | tool_1 compose | `fillPrompt()` |
| P3 | model_1 generate~ | POST /api/model → `callModel()` |
| P3 | human evaluate | 👍/👎 plus a feedback note per test round |
| P3 | human modify → loop | edit the prompt and press "Test again"; earlier rounds stay listed for comparison |
| P4 | tool_1 execute | `executeChain()` (topological, with list mapping, gating and pauses) |
| P4 | human evaluate | the run feedback box in RunPanel |
| P5 | human modify | edit a node's output in the trace |
| P5 | tool_1 execute | `runDownstream()` re-executes the descendants of the edited node only |
| P6–11 model_1 assign | Classifier node (model, validated categorical output, gates) |
| P6–11 model_1 generate~/extract/expand~ | LLM node (map over lists or join them) |
| P8 model_2 assign | Classifier node with model role `model_2` (separate model and system prompt) |
| tool_2 decompose | Split node |
| tool_2 select / tool_1 select | Filter node (keeps items whose label is allowed) |
| tool_2 compose | Join node (an item template plus a separator) |
| tool_2 translate | Query node (list → `{q, maxResults}` record) |
| tool_3 execute | YouTube node → POST /api/youtube |
| tool_2 modify | Text-transform node (regex replace, trim) |
| P11 human select | Human-select node: the run pauses and the user picks one item |

## Open choices (defaults taken)

- Provider: the Claude Code CLI. model_1 = `sonnet`, model_2 = `haiku`.
- YouTube without a key: uses the Data API if `YOUTUBE_API_KEY` is set; otherwise returns search-URL
  records (marked `offline`).
- Layout: three columns (left: goal and subtasks plus the node palette; centre: canvas; right: a
  tabbed node editor, node tester and run panel).
