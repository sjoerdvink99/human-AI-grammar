# NOTES — decisions the design did not determine

The design gives only structure: six process expressions with abstract identifiers (`r1`…`r17`). The goal, the descriptions, the representation descriptions, the references and the images are all empty. **Almost everything about content is therefore my decision.** The design fixed only these things:

- the roles and media
- which steps exist, and their actors
- the data flow between processes

## 1. Domain interpretation

| Decision | Choice |
|---|---|
| What the system is for | Turning a text document into an infographic. The pattern led there: extract text and a graph → keyword selections → instruction text → visuals → a record plus visuals → tool scoring → spatial candidates → composed visual → formal export. |
| r1 / r2 | The source document and the user's intent (audience, focus). |
| r3* | Sections: id, heading, and a summary of up to 60 words that keeps numbers. |
| r4 | Narrative outline: a title root, section nodes, and links typed sequence / cause / contrast / elaboration. |
| r5* / r6* | Data facts per section / a fact-type label from {value, trend, comparison, proportion, rank, event, other}. |
| r7* | One keyword per fact. It must be a verbatim span of the fact; this is enforced in code with a fallback. |
| r8* / r9* | Icon prompts / monochrome 24×24 SVG icons. |
| r10 | Style spec record: `{title, subtitle, palette{background, primary, secondary, accent, text}, font, tone, illustration_prompts[]}`. |
| r11* | 1–3 decorative SVG illustrations (400×300). |
| r12 | Tone, one of {formal, playful, minimal, bold, warm}. |
| r13 | Content metrics record: counts, word totals, icon and keyword coverage, link-type shares, warnings. |
| r14* / r15 | Five layout templates with computed region boxes / the chosen layout. |
| r16 | Canvas as a typed element list (rect / text / svg) rendered to SVG. |
| r17 | Standalone SVG source. |

## 2. Faithfulness choices and deviations

- **P1 second extract.** The prompt uses only r3 and r4, the preceding state. It does not re-read r1. To keep numbers available, I made section texts richer, so they retain numbers.
- **P2.** After the human edits r7 and r8, icons are **not** regenerated, because the design keeps `r9_1`. The edited prompts (r8_2) feed P3. Regenerating reruns the whole extract → generate → translate chain. I treated that as regeneration of the `~` step, not a new step.
- **r6 labels.** They stay read-only, because P1's human modify changes r3 and r5 only. Facts the user adds get no label.
- **P3.**
  - model_1 and model_2 share one CLI function but differ in role config: a separate system prompt and a separate model env var.
  - model_2 receives r10_2 plus r8_2, its preceding state.
  - No image-generation API was available, so "visual" model outputs are SVG written by the LLM.
- **P4 loop.**
  - The design starts P4 from r10_1. My implementation lets the human restyle whatever spec is current, including an edited one.
  - Each round pushes the previous `{style_spec, sections}` to a history list with Revert, as the skill asks for loops.
  - Restyle keeps section ids and the count, and rewrites only headings and texts.
- **P5.**
  - Both tools run deterministically each time the Layout view opens, so they always reflect the current state.
  - r6 (fact types) is not in P5's or P6's state, so the layout and compose code do not use it.
  - Layout scoring is a heuristic I invented: template priors from metrics (sequence share → timeline, contrast share → split, section count and word length → grid, cards or stack), multiplied by the fraction of each card that its content fills, minus a penalty for very tall canvases.
- **P6.**
  - Compose always keeps r16_1, so "Undo all edits" can return to it.
  - "Recompose" overwrites edits after asking for confirmation.
  - Export is explicit, via an "Export SVG code" button. Any later edit clears the export so it is never stale.
- **Versions kept.** sections_1, facts_1, keywords_1, icon_prompts_1, style_spec_1 and canvas_1 are kept. Revert/reset buttons exist for content, spec and canvas.

## 3. Stack and libraries

- Node 20 with Express is the only runtime dependency. The frontend is vanilla ES modules and HTML strings, with no framework and no build step.
- The tools (`public/tools.js`) are pure functions shared by the browser and `node:test`.
- Persistence: `localStorage` autosave, with a 250 ms debounce, plus Save/Open project as JSON.
- I wrote a tiny regex XML highlighter instead of adding a syntax-highlighting library.
- Text wrapping uses an approximate character-width model (0.55 × font size). Layout and compose use the same model, so they agree. Rendered text can differ slightly from the estimate.

## 4. Model calls and prompts

- `claude -p --output-format json --model <role model> --tools "" --system-prompt … --json-schema …`, with the prompt on stdin and `CLAUDECODE` removed from the environment.
- `structured_output` is read from the CLI envelope, with a JSON-in-text fallback. The timeout is 240 s.
- Two system prompts:
  - model_1: "information designer, never invent numbers".
  - model_2: "flat-vector illustrator, basic shapes only, no text or scripts".
- One prompt per operation, built only from the preceding state's representations. Each output is then validated or repaired in code:
  - sections are capped at 6 and get fresh ids
  - outline links are filtered to valid nodes, and every section is linked to the root
  - facts must point at existing sections, and unknown types become `other`
  - keyword spans are enforced
  - colours must be `#RRGGBB`, with defaults otherwise
  - fonts and tones come from enums
  - SVGs are sanitised: no script, foreignObject, event handlers, external hrefs or `<text>`
- Icons are generated in one batched call, not one call per icon, to save time.

## 5. Layout, styling and interaction

- **App shell.** A top bar with Load example, Save, Open and New project. A left stepper has five stages (P3 and P4 share the Style stage). Each stage is enabled once its inputs exist, and shows a check when done.
- **Operation tags.** Every model or tool action shows a monospace tag naming the grammar operation, such as `[model_1 extract]`.
- **Busy overlay.** A spinner, the acting model's name, and elapsed seconds. Errors show as toasts.
- **Outline (r4).** A two-level node-link SVG. The root is on top. Sequence/cause/contrast links are drawn as coloured arcs with labels.
- **Icons view.** Fact cards with the keyword highlighted, inline validation when a keyword is not in its fact, and editable prompts.
- **Style view.** A form with native colour pickers, a font select, and editable illustration prompts. Next to it are tone buttons, round history, a live preview card, and an illustration gallery with Remove.
- **Layout view.** Metric tiles and warnings, then a gallery of wireframe thumbnails with fit bars, sorted by score.
- **Compose view.** An SVG canvas: click to select, pointer-drag to move, an inspector (text, size, line height, width, colour, weight, x/y, z-order, delete), and an exported-code panel with Copy and Download.
- **Infographic look.** Left accent bar, tinted cards, icons in the accent colour, keywords in bold primary colour, and the header illustration top-right. Extra illustrations sit in a footer strip.
- **Example text.** An invented "Riverton protected bike lane pilot" article.

## 6. Verification performed

- `npm test`: 7 tests pass, covering wrapping, validation, sanitising, evaluate, layouts, compose and export.
- `npm run check` passes.
- I called every model endpoint end-to-end against the real CLI. Each returned in 4–18 s.
- A headless-browser walkthrough covered stages 1–5: selecting a layout, dragging an element, exporting SVG, and rendering the exported file standalone.
- That walkthrough found one bug, now fixed: the hidden busy overlay was blocking clicks.

## 7. Did the design remind me of a published system?

Yes, partly. The structure looked to me like the **text-to-infographic authoring** line of work in VIS/HCI research:

- systems that extract data facts and their types from text and then build infographics, such as *Text-to-Viz* (Cui et al., 2019)
- later LLM-based tools that pair extracted keywords with generated icons and illustrations and offer layout recommendations, such as *DataTales*-style or *Infographic-from-text* prototypes

I do not recognise one specific system with certainty. Because no references were given and I did not search, I cannot name the exact original.

These choices came from that background knowledge, not from the design:

- Reading r5/r6 as **data facts with fact types**. The type set {value, trend, comparison, proportion, rank, …} echoes the data-fact taxonomies used in Text-to-Viz and Calliope-style work.
- Reading r7 → r8 → r9 as **keyword → icon prompt → icon**, and r11 as decorative illustrations.
- Reading P5 as **layout recommendation**, with a tool that scores the content and proposes template layouts. The specific templates (timeline, grid, cards, split, stack) are my own.
- Reading r17 as an **SVG export** of the composed infographic.

These choices are my own and not based on prior knowledge:

- the narrative-outline graph and its link types
- the tone set and the restyle loop's behaviour
- the scoring heuristic
- the UI layout
- every prompt
