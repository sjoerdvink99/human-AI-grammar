# NOTES — decisions the design did not determine

The design gave only the structure of 11 processes. It had no goal, no description, no process names or descriptions, no representation descriptions, no references, and no images. So almost every semantic decision below is mine.

## Overall interpretation

- **What the system is.** I read processes 1–5 as an *LLM-chain authoring tool*:
  - P1: break a task into subtasks and compose them into a graph.
  - P2: write a node's prompt; its variables are extracted and become node inputs.
  - P3: unit-test one prompt with example inputs.
  - P4: run the whole chain and inspect the results.
  - P5: edit an intermediate output and re-run.
- **Processes 6–11.** These have no connection to 1–5. I read them as *example chains* that show the step types such a tool provides:
  - classify, generate, extract, and expand
  - split, join, filter, translate-to-query, and API call
  - human select and format

  I implemented each step as a node type that the executor can run, and shipped each process as a loadable example chain.
- **Meaning of every identifier.** Because the design has no representation descriptions, I chose all of these. They are listed in PLAN.md and in `server/templates.js`.
  - r1: task
  - r2*: subtasks
  - r3: chain graph
  - r4: prompt template
  - r5: variables record
  - r6: test inputs
  - r7: filled prompt
  - r8: test output
  - r9: test evaluation
  - r10: chain input
  - r11: final output
  - r12: trace record
  - r13: intermediate output
  - r14: run evaluation
  - r15/r16: re-run output and trace
- **Example chain themes.** These are all my invention:
  - P6: support reply
  - P7: country facts
  - P8: audience-checked joke
  - P9: reading-level simplifier
  - P10: ideas → action plan
  - P11: story builder

## Stack and libraries

- Node 20 with a zero-dependency `http` server. The front end is vanilla ES modules, with no build step and no framework.
- Tests use `node:test`. Playwright was used only outside the repo, for a one-off UI walkthrough.
- **Model provider.** `callModel()` in `server/model.js` spawns `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …` with `CLAUDECODE` removed. The prompt goes in on stdin. Up to 4 processes run at once, and each call times out after 180 s.
- **model_1 vs model_2.**
  - model_1 uses the default model with a "you are one step in a chain" system prompt.
  - model_2 uses `haiku` with a "strict independent judge" system prompt.
  - Both can be overridden through env vars.
- **tool_3.** P7's external API is a deterministic local database of 20 countries (`server/countries.js`), not a network call.
- **tool_1 / tool_2.** These are separate actor instances in the design. They are separate functions here, but in one module, not separate services.

## Data formats

- **Chain (r3).**
  - Node: `{ nodes: [{id, type, label, x, y, config, rep}] }`
  - Edge: `{ edges: [{id, from, to, port}] }`
  - Edges point to a named input port and carry the whole output of the source node.
- **Prompt variables.** These are written `{{name}}`. Port names are exactly the variables found in the prompt, and links to removed variables are dropped (P2 tool_1 modify).
- **Values passed between nodes.** A value is a string, a list of strings, a record, or a list of records. When a list is inserted into a prompt it is rendered as a numbered list. Records are rendered as `key: value` pairs.
- **Query record (r27).** `{ op: "lookup", names: [...] }`. Results (r28*) are records with `found` plus the country fields.
- **Run record (r12/r16).** `{ id, parentId, editedNode, input, status, nodes: {id: {status, output, filled, error, ms, options}}, final, evaluation }`, held in server memory.
- **Persistence.**
  - The chain, plan, and test history are saved in browser `localStorage`.
  - Runs live only in memory for the server process and the page session.

## Model prompts and output validation

- One prompt per node, written by the user (or by the example), with mode-specific suffixes:
  - **classify**: "Choose exactly one category from this list: a | b. Reply with only the category name." The output is matched case-insensitively against the categories, or accepted if exactly one category name is contained in it. Otherwise the call is retried once with a format reminder, then the node fails. The constraint is enforced in code, not only in the prompt.
  - **generate with count > 1**: "Return ONLY a JSON array of N strings." The output is parsed and validated, with one retry.
  - **extract**: "Return only the extracted text… If nothing applies, reply NONE." `NONE` items are dropped by split.
  - **expand**: no suffix.
- **Prompts for P1-composed nodes.** "Overall task: … / This step: … / Input: {{input}}".
- **Per-item mapping (`each`).** This is my mechanism for steps that apply a model to every item of a collection. Examples: P10 `r40* → r41*` and `r44* → r45*`, and P11 `r49* → r50*`. The calls run in parallel.

## Interaction details

- **Layout.** Three columns:
  - left: Plan (P1) and example info
  - centre: node-link canvas, with the run panel (P4/P5) below it
  - right: node inspector (P2) with the unit-test panel (P3)
- **Canvas.**
  - Drag a node's header to move it.
  - Drag from the ● output to a ○ input to connect. Connecting replaces any existing link into that port, and cycles are rejected.
  - Click a link to delete it.
  - Delete/Backspace removes the selected node.
  - Auto-layout is by longest-path depth, wrapping into bands that fit the canvas width.
  - Node colours: purple = LLM, teal = tool, orange = human, grey = input/output.
  - Small grey tags show which design identifier a node produces.
- **P1 compose.** The human picks a step kind for each subtask. Compose then builds a linear chain (input → steps → output), which the human can rewire.
- **P3 loop.** Each test round is kept as a card, newest first, with 👍/👎 and a free-text note (r9). The human edits the test inputs (or the prompt) and presses *Run test again*. Test inputs are pre-filled from the latest run's upstream values when there is one.
- **P4.** Clicking *Run* starts the run on the server. The page polls every 0.9 s, and node status is shown live on the canvas and in the trace: pending, running, done, cached, edited, waiting, error, or blocked. The final output gets 👍/👎 and a note (r14).
- **P5.**
  - Every finished step's output is an editable textarea. Lists are edited one item per line; records are edited as JSON.
  - *Re-run downstream* creates a new run. It reuses upstream outputs and recomputes only the steps after the edit.
  - The run history dropdown keeps every run.
  - The new final output can be compared with its parent run.
- **Human select (P11).** The executor pauses on a promise. The options appear as cards in the run panel, and clicking *Choose this* resumes the run.
- **P8's tool_1 select.** If the single generated item is labelled `safe` it passes through; otherwise a configurable fallback message is used. The same `filter` node keeps matching items of a list in P10.
- **P11's tool_2 modify.** This is a `format` node: a title template, collapsing of blank lines, and an optional word count.

## Steps not in the design

- None were added to the processes. Some implementation pieces have no step of their own: the output node, the `cached`/`override` mechanics, the retry on invalid model output, and polling.

## Did the design remind me of a published system?

Yes. Processes 1–5 strongly resemble **PromptChainer** (Wu et al., CHI 2022 extended abstracts), and its predecessor **AI Chains** (Wu, Terry & Cai, CHI 2022). PromptChainer is a visual node-graph editor for chaining LLM steps. In it:

- users decompose a task and build a chain
- prompt variables in `{{}}` automatically become node input handles
- single nodes can be unit-tested
- the chain can be run with intermediate outputs visible and editable, and debugged by re-running downstream

Processes 6–11 resemble the kinds of example chains and node types described in that work: LLM classification nodes, generation, split/join "helper" nodes, filters, API nodes, and a human-in-the-loop selection node.

These choices came from that recollection rather than from the design:

- The overall interpretation as a **visual LLM-chain builder** with a node-link canvas. The design only says `artifact graph`.
- The **`{{variable}}` syntax** and **"variables become input ports"** as the meaning of P2's tool extract/modify.
- The **node-type catalogue**:
  - LLM generate/classify
  - split/join/filter helpers
  - an API node
  - a human-select node
  - a format/JS-like processing node
- Reading processes 6–11 as **example chains** rather than separate application modes.
- P3 as **unit-testing a single node**, and P5 as **editing an intermediate output and re-running downstream**.

These are my own and were not taken from PromptChainer as far as I recall:

- the country database API
- the template themes
- the `each` mapping flag
- the model_2 judge role configuration
- the specific UI layout and visual style
