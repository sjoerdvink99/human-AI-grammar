# NOTES — decisions the design did not determine

`design.json` holds only 14 grammar expressions and their connections. The name ("System X"), goal, description,
process names and descriptions, representation descriptions, references and images are all empty. So every
choice about *meaning* is mine. I inferred it from the structure: a lot of `instruction graph`, the pattern
`tool compose → model_1 generate~ → tool compose` repeated many times, and evaluators that are a tool, code or a second model.

## Overall interpretation
- **What the system is:** a node-based visual environment for prompt engineering and evaluation. The repeated `instruction graph` that a human composes and later modifies became a flow canvas. Each process is a combination of node types on that one canvas, not a separate screen.
- **Meaning of each identifier** (none were described):
  - r1: prompt template. r2: input text values. r3, r58: model settings.
  - r4, r12, r18, r30, r59: the flow graph.
  - r5 and the other `instruction record*` before a generate: one request per (filled prompt × model × sample).
  - r6 and the other `artifact language*`: response texts. r7 and the other `artifact record*`: response records.
  - r8: the response inspector. r9: inspector settings.
  - r10: earlier conversation turns. r11: the next chat message.
  - r17, r34: a rule-based check. r22, r35, r54: pass/fail.
  - r25: evaluator code. r26: its numbers.
  - r29: an editable table.
  - r38, r39: grader criteria and grader model. r41: score.
  - r44: extraction instruction. r46: extracted number.
  - r49: plot spec.
  - r64: split rule. r65: split pieces.
  - r69: drilldown view. r70: the selected response.
  - r71: CSV table.
- **Same identifiers across processes:** r18 and r4 are the same canvas. I did not add separate stores per process id. The ids are kept traceable in code comments and in the README table.
- **Triggers** (no process descriptions):
  - Model generation runs when the human presses ▶ Run on a Prompt or Chat Turn node.
  - The `tool evaluate` in processes 4, 6 and 10 directly follows generation, so Simple Evaluators connected downstream re-run automatically after a generate.
  - Code, LLM-scorer and LLM-extractor evaluators run when the user presses ▶ Run.
  - Inspect and Plot views and Split outputs are derived, so they update on their own.
- **Loops:**
  - P1, P4, P8 and P10 close their loop with a human modify. That is just "edit and run again". A yellow "edited since last run" banner marks nodes whose settings changed since their last run.
  - P10 compares r56 with the earlier r24. So evaluator nodes keep up to 10 previous runs, show the previous chart dimmed under the current one, and list a run-history summary. Prompt nodes keep only the latest records, because no process compares earlier responses.
- **P6 vs P4:** both use the same Simple Evaluator node. In P6 the comparison value references a table column through a `{#column}` metavariable. That is how a "specify after generate" check against expected answers works.
- **P11:** chaining is a Prompt node whose variable is connected to another Prompt's output. The upstream variables are carried forward so results can still be grouped by the original inputs.
- **P12:** `tool extract` became a Split node (list items, lines, sentences, code blocks, regex separator). Its pieces feed a downstream prompt.
- **P13:** `tool translate` to r69 is an enlarged drilldown modal (strip chart and a table of responses). `human select` picks a row or point. r70 is shown as a pinned "Selected response" card with copy-as-JSON.
- **P14:** a response table modal with CSV download. You reach it from Prompt, Split and Inspect nodes and from the side panel.

## Data formats
- Template syntax: `{var}` for an input handle, `{#column}` for a metavariable (table column, split index). `\{` escapes a brace.
- Combination rule:
  - Variables fed by different nodes take the cartesian product.
  - Variables fed by the same node move together (same row or item).
  - The result is then multiplied by models × samples.
- A table column feeds a variable with the same name, otherwise the first column. All columns of the row travel along as metavariables.
- `ResponseRecord` fields: `{id, sourceNode, template, prompt, model, sample, vars, metavars, history?, response, error?}`. An `EvaluatedRecord` adds `eval {value, kind, explanation?, error?, evaluator}`.
- Categorical evaluation values are `"pass" | "fail"`. Numeric values are plain numbers. Code evaluators may return booleans, which become 1/0.
- Flow persistence: the whole store (nodes, edges, records, eval runs) autosaves to `localStorage`. It can be exported and imported as a JSON file.

## Model prompts (all in code, one per operation)
- **model_1 generate:**
  - The filled prompt is sent as the user message.
  - System message: the node's optional "system" field. If empty, it is "You are a helpful assistant. Answer the user message directly. Do not mention tools, files or code environments." This replaces Claude Code's agent prompt.
  - Built-in tools are disabled (`--tools ""`).
  - Chat history (P3) is rendered as a transcript ("User: … / Assistant: …") followed by the new user message. The CLI takes one prompt, not a message list.
- **model_2 evaluate** (`server/prompts.ts`):
  - System prompt: strict evaluator.
  - User prompt: the criteria, the scale and the response; the original prompt is included when available.
  - Output is constrained with `--json-schema` `{score, explanation}`, then validated server-side. Out-of-range or non-numeric scores are rejected and shown as errors.
- **model_2 extract:**
  - System prompt: extract one number, or null if absent.
  - Output is constrained with `{value: number|null}` and validated.
- Default model for everything: `haiku`, for speed and cost. `sonnet` and `opus` can be selected per node. Prompt nodes allow several models at once, for comparison.

## Libraries and stack
- Vite + React 18 + TypeScript. React Flow (`@xyflow/react` v13, using its new `Changeset.applyTo` API) for the canvas. `zustand` for state. Express 5 + `tsx` for the backend. Vitest for unit tests. Playwright for the smoke test in `scripts/e2e.mjs`; it uses a locally cached Chromium.
- Charts are hand-written SVG; no chart library.
- Code execution:
  - JavaScript runs in `node:vm` with a 1 s timeout per call. This is not a security sandbox; the app is meant for local use.
  - Python runs through `python3 -I` with a 10 s timeout.
- Concurrency: at most 4 model calls run in parallel, both client-side and server-side. A run that would make more than 40 calls asks for confirmation first.

## Layout, styling and interaction
- Layout:
  - Top toolbar with add-node buttons grouped as Inputs / Prompts / Evaluators / Views, plus Export / Import / Example.
  - A full-height canvas with minimap and zoom controls.
  - An optional right-hand inspector panel, opened from "inspect" on a node.
  - Modals for the table and the drilldown. A floating card at the bottom left for the selection.
- Nodes: a colored kind badge (inputs blue, prompts purple, evaluators red, views green), an editable title, a green ▶ Run button, a progress bar while running, a yellow stale banner, and red inline errors.
- Prompt variables become labelled input handles on the prompt node automatically as you type `{name}`. Each handle accepts one connection; a new connection replaces the old one.
- Evaluator charts are horizontal: one row per group. Categorical results are shown as pass-rate bars. Numeric results are shown as dots with a mean tick (and a light mean bar in "bar" mode). By default the chart groups by the first variable that varies.
- The Plot node offers mean bars, strip plot or histogram, plus a y-grouping and a color-by variable.
- A starter example flow (animals → fact prompt → inspect, a "mentions the animal" check, a word-count code evaluator and a plot) loads on first visit.
- `window.sysx.useStore` is exposed for the smoke test and for debugging.

## Did the design remind me of a published system?
Yes. The structure strongly resembles **ChainForge** (Arawjo et al., "ChainForge: A Visual Toolkit for Prompt Engineering and LLM Hypothesis Testing", CHI 2024). The clues:
- a human-composed instruction graph;
- combinatorial expansion of prompts × inputs × models;
- inspectors;
- simple, code-based and LLM-based evaluators;
- tabular inputs;
- chat turns;
- prompt chaining;
- split nodes;
- plot nodes;
- table export.

The design lists no references, and I did not look the system up; everything below comes from my memory of it.

Choices that came from that knowledge rather than from the design:
- **The concept itself:** reading the anonymous graph as a node-based prompt-flow editor with these node types (Text Fields, Tabular data, Prompt, Chat Turn, Inspect, Simple Evaluator, Code Evaluator in JS/Python with an `evaluate(response)` function, LLM Scorer, Split, Plot/Vis). The design does not name any of them.
- **Templates and combinations:** `{var}` template variables shown as input handles on the prompt node; `{#col}` metavariables for table columns; cartesian product across inputs × models × samples ("num generations"). I took all of this from my memory of ChainForge's conventions.
- **Inspection and charts:** grouped "response inspector" with a table vs grouped layout; plots of evaluation scores grouped by prompt variables, colored by model.
- **Chat Turn:** continuing a conversation with a follow-up message.
- **Process 8's extractor:** reading it as an LLM-based numeric extractor sitting beside an LLM scorer is my own guess, loosely informed by ChainForge's LLM evaluator.
- **Choices that did *not* come from ChainForge** (I either do not recall it doing these, or I deliberately simplified):
  - the previous-run chart kept beside the current one (P10);
  - the drilldown modal with a pinned selection card (P13);
  - the stale-edit banner;
  - automatic cascade of simple evaluators after generation;
  - the Claude CLI provider;
  - the SVG charts;
  - the visual styling.
