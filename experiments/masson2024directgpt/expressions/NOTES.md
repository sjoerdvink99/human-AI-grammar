# NOTES — decisions the design did not determine

The design gives nine process expressions and nothing else: no goal, no system or process
descriptions, no representation descriptions, no references, no images. So everything
below except the steps themselves was my choice.

## Overall interpretation

- **One app, two workspaces.** P1–P5 all work on `text`; P6–P9 all work on `svg`/`drawing`.
  The design does not connect the two groups, so I put them side by side as independent panes
  (Document left, Drawing right) instead of embedding drawings in the document.
- **The chain order is not enforced.** The design chains text_1 → text_2 → … → text_6 and
  svg_2 → … → svg_5 across processes. I read that as "each operation works on the current
  version", so the user can run local, referential, global and tidy edits (and shape, point
  and command edits) in any order and as often as they like. Every result is a new version.
- **Entry points.** P1 and P6 begin from an instruction the user types. Every other process
  begins from whatever version is current.
- **The document cannot be edited by hand.** The design has no `[human modify]` on text, so the
  document view can be selected but not typed into. The same goes for the SVG source, which is
  shown read-only.

## Representations (contents inferred)

| Identifier | Chosen format |
| --- | --- |
| text | plain text with light Markdown allowed, rendered as `pre-wrap` serif prose (Markdown is not rendered) |
| span | `{start, end, text}` character offsets into the current text |
| referents* | an array of spans, shown in the document as `@1`, `@2` highlights and as removable chips |
| replacement | the new span text only. Model output is stripped of code fences and of the span markers, and the original span's leading/trailing whitespace is kept |
| svg | standalone SVG string. A `viewBox` of `0 0 800 600` is requested. After sanitizing, each drawable element has a `data-shape-id` |
| drawing | the SVG rendered inline in the canvas (aspect-fit, on a checkerboard background) |
| shapes* | `{id (data-shape-id), tag, bbox in SVG user units}` |
| locations* | `{x, y}` in SVG user units, computed from clicks with `getScreenCTM().inverse()` |
| command | `{label, text}`. `text` is the draw instruction, normalised. `label` is the first three words with a leading "draw/add/place/put a/an/the" removed |
| *_prompt | composed strings (see prompts below), shown under "Last prompt sent to the model" |

## Tool steps (deterministic)

- **P2/P3/P7/P8/P9 `[tool compose]`** are pure functions in `shared/tools.js`. They check that
  the spans still match the text, and that at least one shape or location is selected.
- **P2 second `[tool compose]`** splices the replacement into the text at the span offsets.
- **P5 `[tool modify]` × 2.** The design does not say what these do. I chose (1) whitespace
  normalisation (line endings, trailing spaces, repeated spaces, runs of blank lines) and then
  (2) smart typography (curly quotes, em/en dashes, ellipsis). Both run from a single "Tidy"
  button and produce two versions (text_5, text_6).
- **P6 `[tool modify]` svg_1 → svg_2** is `sanitizeSvg`. It parses with DOMParser, removes
  script/foreignObject/iframe/etc., `on*` handlers, external hrefs and `javascript:`. It
  ensures a viewBox, removes fixed width/height, and assigns unique `data-shape-id`s.
  I apply the same function to the outputs of P7–P9 as validation of generative output,
  although the design does not list a tool modify step there.
- **`[tool translate]` svg → drawing** is inline DOM rendering. Selection outlines and
  location markers go on an overlay `<g>` that is never stored in the SVG.
- **P9 `[tool translate]` draw_instruction → command** runs automatically each time a P8 draw
  succeeds. Duplicate instructions are de-duplicated, and the new command becomes active.

## Model steps and prompts

- Provider: the Claude Code CLI, `claude -p --output-format json --tools "" --system-prompt …`.
  The prompt goes in on stdin, `CLAUDECODE` is removed from the environment, the default model
  is used (override with `CLAUDE_MODEL`), and the timeout is 240 s. Everything goes through
  `callModel()` in `server/model.js`.
- There are two model roles (system prompts): a **writer** (P1–P4: "output only the requested
  text, no preamble or fences") and an **SVG illustrator** (P6–P9: "output only valid standalone
  SVG").
- Prompt contents, one per operation, built only from the preceding state:
  - P1: the request, plus "return only the document".
  - P2: the full document with the span marked `⟦…⟧`, the span repeated, the instruction, and
    "return only the replacement text".
  - P3: the full document, the referents numbered `@n` with character ranges, the instruction,
    and "return the complete revised document".
  - P4: the full document, the instruction, and "return the complete revised document".
  - P6: the description, the 800×600 viewBox, the id rules, and the no-script rules.
  - P7: the current SVG, the selected shapes (id, tag, bbox), the instruction, and "change only
    the selected shapes, keep others exactly".
  - P8/P9: the current SVG, what to draw, the numbered coordinates ("one instance centred on
    each"), and "leave existing elements unchanged".
- Output validation: empty outputs are rejected. SVG is extracted with `<svg…</svg>` and must
  parse. Errors appear in a red box under the pane, and the previous version stays current.
- `~` handling: a busy veil with a spinner and a message covers the artifact and disables that
  pane's controls during a call. There is no streaming, because the CLI JSON mode returns once.
  Results are committed right away (the design has no human review step after the model steps),
  and the version menu serves as undo and revert. There is no explicit "regenerate" button.
  Re-submitting the same form does the same thing.

## Interaction details

- **Selecting text.** A mouse or Shift+keyboard selection in the document becomes `span` and is
  redrawn as a blue highlight, so it survives when focus moves to an input.
- **Referents (P3).** The user writes an instruction that uses `@1`, `@2`, then selects a passage
  and presses "Add selection as @n" for each one. Order follows the design: specify first, then
  select. Referents are cleared after each new version.
- **Shapes (P7).** Click selects one shape. Shift-click adds or removes shapes. Clicking the
  background clears the selection. Hovered shapes get a glow, and selected shapes get a dashed
  bounding box.
- **Locations (P8/P9).** In "Draw at points" or "Reuse command" mode, each click adds a numbered
  marker. "clear" removes them all.
- Text operations sit on tabs: Rewrite selection / Rewrite with references / Rewrite all / Tidy.
  Drawing operations sit on tabs: Edit shapes / Draw at points / Reuse command. The active
  drawing tab sets what a canvas click does.
- **Versions.** Each pane has a "Version" dropdown (`v3 · rewrote all: …`). Picking an older
  version makes it current. New results are appended, and history is never truncated.
- **Persistence.** `localStorage` holds versions, the current index and commands. "Reset
  workspace" clears it all after a confirm.
- Collapsible panels show the last composed prompt and the syntax-highlighted SVG source.

## Stack and styling

- Node 20 with `node:http`, no runtime dependencies, and vanilla ES-module front end with no
  build step. `playwright-core` is a dev dependency used only by `e2e/walkthrough.mjs`.
- Tests: `node --test` on the pure tool functions. Syntax check: `node --check`.
- Styling is neutral: a warm grey background, white cards, one blue accent, amber for referents,
  serif document text and a sans-serif UI. Above 1000 px the layout has two columns, below it
  has one.

## Verification

- `npm run check` and `npm test` (8 tests) pass.
- `e2e/walkthrough.mjs` ran all nine processes against the real CLI in headless Chromium. Each
  step produced a new version with no page errors. Results: P2 rewrote the span in capitals.
  P3 swapped the two referenced paragraphs. P4 shortened the text. P5 produced v5 and v6 with
  curly quotes and an ellipsis. P6 drew a landscape. P7 turned the selected sun red. P8 added
  pine trees at the two clicked points and created the "small pine tree" command. P9 drew
  another tree at a new point.
- The walkthrough found one bug, which is fixed: the CSS `display:flex` on forms overrode
  `hidden`, so every tab panel was visible at once.

## Did the design remind me of a published system?

Yes. Taken together, these steps remind me of **DirectGPT** (Masson, Malacria, Casiez &
Vogel, CHI 2024, "DirectGPT: A Direct Manipulation Interface to Interact with Large Language
Models"). As I remember it, DirectGPT has a text-editing task and an SVG-drawing task. It lets
users select parts of the output to scope a prompt, refer to selected objects inside a prompt,
and save prompts as reusable toolbar commands, and the model produces SVG code that is then
rendered. I did not look the paper up, and my memory of its details may be wrong.

Choices that came from that memory rather than from the design:

- **Reading P9 as "save the draw instruction as a reusable command, shown as a button".**
  The design only says `[tool translate]` draw_instruction → command, and that command is reused
  with new locations. The toolbar-of-commands idea is from DirectGPT.
- **Reading process 6–9's `formal` medium as SVG specifically**, with the model writing SVG
  markup that is rendered. The identifiers `svg_n` already say SVG, so this is mostly from the
  design, but expecting full-SVG round-trips (the model returns the complete updated SVG each
  time) is how I recall DirectGPT working.
- **Pairing a text editor and a drawing editor in one app.** The design does not connect the two
  groups. Putting them in one tool with matching interaction patterns follows my memory of
  DirectGPT's two task types.

Choices that are my own and not, to my knowledge, from DirectGPT: the `@n` chip syntax for
referents (DirectGPT, as I recall, used drag-and-drop of selected objects into the prompt), the
`⟦…⟧` span markers, the two "tidy" passes for P5 (I do not remember what DirectGPT's
deterministic text steps were, if any), the shape and location overlays, the version dropdown,
localStorage persistence, and the visual style.
