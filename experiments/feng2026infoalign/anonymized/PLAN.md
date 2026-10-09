# PLAN — System X

The design (`design.json`) has six processes, but no goal, no descriptions, no representation descriptions, no references and no images. Every identifier (`r1` … `r17`) is abstract. So the plan starts with an **interpretation**: one domain that fits every type signature. (Per the experiment's instructions, I take my recommended default instead of asking.)

## Interpretation: text → infographic authoring tool

The structure suggests a pipeline that turns a long text into a composed visual:

- **P1** extracts text items, a graph, and labelled items from a document.
- **P2** picks phrases, writes prompts, and turns them into visuals.
- **P3** creates a record and then images from it.
- **P4** is a categorical "restyle" loop.
- **P5** has tools score the content and propose spatial layouts, and a human picks one.
- **P6** composes a visual, lets a human edit it, and exports code.

I read this as **turning a text document into an infographic**.

## Representations

| id | role · medium | Contents (inferred) | Code |
|---|---|---|---|
| r1 `source_text` | artifact language | the pasted source document | `state.source_text` (public/app.js) |
| r2 `intent` | instruction language | the user's goal, e.g. audience or focus | `state.intent` |
| r3 `sections`* | artifact language | 3–6 short section statements (heading + 1 sentence) | `state.sections[]` `{id, heading, text}` |
| r4 `outline` | artifact graph | narrative graph: title node + section nodes with typed links (sequence / cause / contrast / elaboration) | `state.outline {nodes, links}` |
| r5 `facts`* | artifact language | data facts, each a short sentence tied to a section | `state.facts[]` `{id, sectionId, text}` |
| r6 `fact_types`* | label categorical | one label per fact, from {value, trend, comparison, proportion, rank, event, other} | `state.fact_types[]` `{factId, type}` |
| r7 `keywords`* | selection language | one keyword span per fact; **must be a substring of the fact** (validated in code) | `state.keywords[]` `{factId, keyword}` |
| r8 `icon_prompts`* | instruction language | an icon description per keyword | `state.icon_prompts[]` `{factId, prompt}` |
| r9 `icons`* | artifact visual | SVG icon per prompt (sanitised, 24×24 viewBox) | `state.icons[]` `{factId, svg}` |
| r10 `style_spec` | artifact record | `{title, subtitle, palette{background,primary,secondary,accent,text}, font, tone, illustration_prompts[]}` | `state.style_spec` |
| r11 `illustrations`* | artifact visual | 1–3 decorative SVG illustrations | `state.illustrations[]` `{prompt, svg}` |
| r12 `tone` | instruction categorical | one of {formal, playful, minimal, bold, warm} | `state.tone` |
| r13 `content_metrics` | evaluation record | deterministic counts and lengths, plus per-layout fit scores | `state.content_metrics` |
| r14 `layout_candidates`* | artifact spatial | 5 deterministic layout templates with box positions | `state.layout_candidates[]` |
| r15 `layout` | artifact spatial | the chosen layout | `state.layout` |
| r16 `canvas` | artifact visual | composed infographic as an element list rendered to SVG; editable | `state.canvas` (`_1` composed, `_2` edited) |
| r17 `svg_code` | artifact formal | exported standalone SVG markup | `state.svg_code` |

## Transformations

| Process | Step | Function / component | File |
|---|---|---|---|
| P1 | [model_1 extract] r1+r2 → r3*, r4 | `extractSections` / POST `/api/p1/extract-sections` | server/operations.js |
| P1 | [model_1 extract] → r5*, r6* | `extractFacts` / POST `/api/p1/extract-facts` | server/operations.js |
| P1 | [human modify] r3, r5 | editable section and fact lists in the "1 · Content" view | public/app.js |
| P2 | [model_1 extract] r5+r6 → r7* | `extractKeywords` | server/operations.js |
| P2 | [model_1 generate]~ → r8* | `generateIconPrompts` | server/operations.js |
| P2 | [model_1 translate] r8 → r9* | `translateIcons` | server/operations.js |
| P2 | [human modify] r7, r8 | editable keyword and prompt fields beside each icon | public/app.js |
| P3 | [model_1 generate]~ r3+r5+r8 → r10 | `generateStyleSpec` | server/operations.js |
| P3 | [human modify] r10 | style form (title, colours, font, illustration prompts) | public/app.js |
| P3 | [model_2 generate]~ r10 → r11* | `generateIllustrations` (separate model config) | server/operations.js |
| P4 | [human specify] r12 | tone buttons in the Style view | public/app.js |
| P4 | [model_1 generate]~ r10+r3+r12 → r10, r3 (loop) | `restyle`; earlier rounds kept in history with revert | server/operations.js, public/app.js |
| P5 | [tool_1 evaluate] → r13 | `evaluateContent` | public/tools.js (shared, tested) |
| P5 | [tool_2 generate] → r14* | `generateLayouts` | public/tools.js |
| P5 | [human select] → r15 | gallery of layout wireframes | public/app.js |
| P6 | [tool_3 compose] → r16_1 | `composeCanvas` | public/tools.js |
| P6 | [human modify] → r16_2 | SVG canvas editor: drag, inline text edit, delete | public/app.js |
| P6 | [tool_3 translate] → r17 | `canvasToSvg` + highlighted code view + download | public/tools.js |

## Open choices (defaults taken)

- **Stack.** Node 20 with Express. The backend owns model calls. The frontend is vanilla ES modules with no build step. Tools are pure functions shared by the browser and `node:test`.
- **Model provider.** One function, `callModel()` in `server/model.js`. It spawns `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment.
- **Model roles.**
  - model_1 is the "analyst/writer" (`MODEL_1`, default `sonnet`).
  - model_2 is the "illustrator" (`MODEL_2`, default `sonnet`), with its own system prompt.
- **Image generation.** No image API is available, so all visuals are model-written SVG. The server sanitises them.
- **Persistence.** The whole state is kept in `localStorage`, plus JSON import and export.
- **Layout.** A left stepper with six stages, matching the processes. The main panel shows the current stage.
