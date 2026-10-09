# NOTES — decisions the design did not determine

`design.json` gives 15 process expressions. It has no goal, no system or process descriptions, no
representation descriptions, no references and no images. The meaning of every representation and the purpose
of every process are therefore my interpretation of the structure. Each choice is listed below.

## Overall interpretation

| Open question | Choice |
| --- | --- |
| What the system is for | An exploration tool for **data-visualization code**. Charts are the nodes of a version graph, and you branch from them with AI and non-AI operations. The basis is the repeated `formal → [tool execute] → visual → [tool compose] → graph` pattern, with `r3` re-versioned after every process. |
| What `artifact formal` is | **Vega-Lite v5 JSON**. It runs deterministically in the browser, is easy for a model to produce and validate, and has native `hconcat`/`vconcat`/`layer` operators, which suits the categorical choice in P8. Alternatives I considered: Python/matplotlib (needs a sandbox) and p5.js (a creative-coding reading). |
| What `artifact visual` is | The SVG rendered by Vega's headless `View.toSVG()`. It is stored on the node and shown as an `<img>` data URI. |
| What `artifact graph` (r3) is | A DAG of chart nodes. Edges run from source chart(s) to derived chart. Combined and blended nodes have several parents. |
| `selection record` (r4, r21, r25, …) | An ordered list of node ids. Click selects one node; Shift/⌘/Ctrl-click builds a multi-selection, and click order is kept. |
| `r5` instruction | Free natural-language text in an "Ask AI" box on the selected node. |
| P3 (r9 → r10* → r11 → r5_2) | "Suggest instructions": the model proposes 4 sharper or alternative instructions. Clicking one **replaces** the instruction text, which stays editable. That replacement is the `compose` into r5_2. |
| P4 r12 (`artifact record`) | A list of **widget specs**: `{name, label, kind: slider/select/color/checkbox/text, default, min, max, step, options, description}`. |
| P4 r14 | A **parameterised Vega-Lite template** with `"{{name}}"` placeholders. A whole-string placeholder is replaced by the typed value; a placeholder inside a longer string is interpolated. |
| P4 r16 (`translate` → visual) | The widget panel UI generated from r12. |
| P5 loop | Changing a widget sets r17 (values). The template is instantiated (`tool modify`) and re-executed, updating the node in place without creating a new node. Out-of-order renders are dropped. |
| P6 r18 / r19 | Deterministic extraction of **literals** from the code: numbers, booleans, colours, enum-like strings (mark type, encoding type, aggregate, scheme, …) and other strings. `data`, `field`, `url`, `filter`, `calculate` and similar keys are skipped. The literals are shown as a "Tweak values" table of sliders, colour pickers, selects and checkboxes. |
| P7 loop | Tweaks are stored as overrides keyed by JSON path and applied to the node's source code (the template for widget nodes) before execution, in place. A *Reset tweaks* button clears them. |
| Scope of P6/P7 | The design attaches P6/P7 to r14 (widget nodes) only. I made the Tweak tab available on **every** node because the operation applies to any code. |
| P8 r22 (`instruction categorical`) | `hconcat` (side by side), `vconcat` (stacked), `layer` (overlay). Layering a concat or facet chart is refused with an explanatory error. |
| P9 | Direct code editing in a CodeMirror editor ("Code" tab). *Run* re-executes the node in place. The design has this only for the combined node (r23); I enabled it on **every** node. Running edited code clears literal tweaks. |
| P10 | "Blend into a new chart" makes two model calls. The first writes a natural-language blend instruction (r28) from the selected charts' code and the graph history. The second writes code from that instruction plus the source code. The instruction is stored on the new node and shown as its provenance. |
| P11 `[model extract]` | "Extract part": the model pulls a part of the chart (a data subset, a single layer or view, an aggregate) into a new standalone chart, following the instruction. |
| P12 r40 (`artifact language`) | A comparison `{summary, points: [{text, nodeIds}]}`. Each point is linked to the chart(s) it talks about, so P13's `tool extract` (span → code) is deterministic. |
| P13 r41 | Selecting a comparison point, or one of its node-id chips, picks the node whose code becomes r42. A follow-up instruction then goes through the same modify prompt as P2. |
| P14 | "Regenerate": re-runs `model modify` on the **parent's** code with the node's original instruction and replaces the node's content (`tool modify` on the graph). Earlier generations are kept in `node.history` and can be restored from a "Versions" tab. It is offered only for single-parent AI-edit, extract and comparison-follow-up nodes. |
| P15 | "Delete": removes the node and any descendants left with no parent; descendants that still have another parent survive. A confirmation dialog appears first. |
| How processes start | P1 starts from a Start panel: pick an example or paste any spec. Every later process starts from selecting node(s) in the graph, as the connections list. |
| Which code is "the code of a node" | The *effective* code: the template instantiated with widget values, with literal tweaks applied. That is what is sent to the model and combined, so you get what you see. |

## Model prompts (all in `server/prompts.ts`)

- **Shared Vega-Lite system prompt:** "expert in Vega-Lite v5". It lists the available `data/<file>` datasets,
  says to keep the existing data source, requires strict JSON and requires the `$schema` field. Spec-producing
  calls must reply with one fenced JSON block.
- **modify:** current spec + instruction → the full modified spec, changing only what the instruction asks for.
  Used by P2, P13 and P14.
- **suggest:** spec + draft instruction → `{"suggestions":[4]}`. The first suggestion sharpens the draft; the
  others are alternatives.
- **widgetDesign:** graph history + spec + "what to control" → `{"widgets":[1–5]}`. Defaults must match the
  current chart, and select options must be real field names.
- **widgetTemplate:** spec + request + widgets → a template that uses every widget and reproduces the current
  chart when filled with the defaults.
- **blendInstruction:** history + selected specs → `{"instruction"}` (2–4 sentences).
- **blendCode:** source specs + instruction → spec.
- **extract:** spec + "what to extract" → a focused standalone spec.
- **compare:** specs with ids → `{"summary","points":[{"text","nodeIds"}]}`, 3–8 points written for
  non-programmers.

## Validation of generative output

- **Specs:** JSON is extracted (tolerating fences and surrounding prose), parsed and compiled with `vega-lite`.
  On failure the model gets **one retry** with the error appended.
- **Widgets:** malformed entries are dropped and numeric types coerced. The template must contain placeholders
  and compile once its defaults are filled in. Widgets the template doesn't use are dropped.
- **Comparisons:** node ids are filtered to the ones actually compared, and points with no valid id are dropped.
- **Execution:** runtime errors such as data-loading failures are caught and shown on the node, which gets a red
  border and an error message, instead of crashing the app.

## Stack, libraries, data formats

- **App:** Vite + React 19 + TypeScript frontend, and an Express 5 backend run with `tsx`. `npm run dev` starts
  both via `concurrently`, with Vite proxying `/api` and `/data`.
- **Model provider:** the Claude Code CLI, called as
  `claude -p --output-format json --tools "" --system-prompt <…>` with the prompt on stdin, `CLAUDECODE`
  removed from the environment, and a temporary working directory. The JSON `result` field is used. This all sits
  behind `callModel()` in `server/model.ts`. Timeout: 240 s.
- **Libraries:**
  - `vega`, `vega-lite`: execution
  - `@xyflow/react` + `@dagrejs/dagre`: graph view, top-to-bottom layered layout, view refit when nodes are added or removed
  - `@uiw/react-codemirror` + `@codemirror/lang-json`: code editor
  - `vega-datasets`: sample data served at `/data`
- **State:** a React `useReducer` store in a context, persisted to `localStorage`, with *Export* and *Import* of
  the whole session as JSON and a *Clear* button. No server-side persistence.
- **Pending model work:** each call shows as a job toast (spinner) in the bottom-left of the graph. Failures stay
  visible with the error until dismissed. Several jobs can run concurrently, and node ids are reserved so they
  don't collide.
- **Node ids:** `n1`, `n2`, …
- **Node labels:**
  - roots: the example's name
  - AI edits: the instruction, truncated
  - combine: `op: n1 + n2`
  - blend: `Blend: …`
  - extract: `Extract: …`
  - widgets: `Widgets: <labels>`
  - Labels can be edited inline in the inspector.

## Layout and styling

- **Layout:** two columns. The graph canvas is on the left. A 520 px right sidebar holds the Start panel, the
  inspector (one selected node), the selection panel (2+ selected) and comparison panels.
- **Inspector:** a header (id, origin badge, editable label, *Regenerate*, *Delete*), a provenance line, a large
  chart, then the tabs *Ask AI*, *Widgets*, *Tweak values*, *Code* and *Versions*.
- **Graph nodes:** 200×170 cards with the id, a colour-coded origin badge, a thumbnail and the label. A
  multi-selection shows the click order as numbers.
- **Look:** neutral light theme with an indigo accent and a system font. No CSS framework.

## Verification done

- **Static checks:** `npm run typecheck` is clean. `npm test` passes 7 unit tests covering template
  instantiation, widget sanitising, literal extraction and override, combine operators and JSON extraction.
  `npm run build` succeeds, and `npm start` serves the built app.
- **Model endpoints:** all six were called against the real CLI (modify, suggest, widgets, extract, compare,
  blend), each answering in 4–12 s.
- **Browser walkthrough:** `scripts/e2e-walkthrough.cjs` exercised P1–P15 in order in headless Chromium, and
  every transformation was reachable and produced the expected change.
- **Not covered:** the e2e script is not wired into `npm test`, because it needs Playwright and a Chromium binary
  and makes real model calls.

## Did the design remind me of a published system?

Yes, partly, though I built from the structure and not from a remembered spec.

- **Spellburst** (Angert et al., UIST 2023). This was the strongest association. It is a node-based canvas for
  LLM-assisted creative coding (p5.js): prompt-driven edits create new nodes; nodes can be merged
  "semantically" (the LLM writes a merged prompt, then code) or "syntactically"; numeric literals become
  sliders; and versions can be compared and explained. P10's two-step merge (model writes an instruction, then
  code), P6/P7's literal sliders and P8's deterministic merge closely match my memory of it. Its domain was
  generative art (p5.js sketches), not charts.
- **DynaVis** (Vaithilingam et al., CHI 2024). The model-synthesised widget panel for editing a Vega-Lite
  visualisation matches P4/P5.
- **Data Formulator 2.** The branching history of chart versions is loosely similar.

Choices that came at least partly from this prior knowledge, not from the design:

- **Vega-Lite as the formal medium.** It was influenced by DynaVis using Vega-Lite, as well as by the practical
  reasons above. A Spellburst-faithful reading would have used p5.js sketches. The design does not decide
  between them.
- **Reading r12/r14/r16 as "AI-designed widgets + parameterised template + generated panel"** (P4/P5). This
  comes from DynaVis.
- **Reading P6/P7 as deterministic literal extraction rendered as tweak controls**, and P8 as a non-AI
  ("syntactic") merge, set against P10 as an AI ("semantic") merge with an intermediate natural-language
  instruction. These come from Spellburst.
- **Reading P12/P13 as an explanation of differences** whose parts link back to specific nodes' code. This is
  inspired by Spellburst's version comparison. Linking each point to node ids is my own mechanism for making the
  span → code extraction deterministic.
- **Labelling P11 as "Extract part"** and P3 as instruction suggestions. These are my own readings of the
  operation names, not recalled from either system.
