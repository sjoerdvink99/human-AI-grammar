# NOTES — decisions the design did not determine

`design.json` gives only the six process expressions. It has no name beyond "System X", and no goal, description, representation notes, references or images. So everything below except the sequence of typed steps was my decision.

## Overall interpretation

- **What the system is:** a tool that turns a text into an infographic. I inferred this from the identifiers: `source_text`, `story_goal`, `story_pieces`, `story_links`, `story_units`, `insight_labels`, `highlights`, `icon_keywords`, `charts`, `style`, `icons`, `layout_blueprints` and `infographic`, ending in `svg_file`.
- **How the processes connect:** they run as one five-tab wizard: Story → Visuals → Style & icons → Layout → Infographic. Process 4 (style refresh) is a button inside the Style tab, because it shares `style_1` with process 3. Processes 5 and 6 are two tabs, and selecting a blueprint composes it straight away.
- **Triggers:** each model step starts from a button. Steps that follow each other with no human step between them run as a chain: extract story → extract units; highlights → icon keywords → charts. The layout tools (tool_1, tool_2) run automatically when the Layout tab opens. Composing (tool_3) runs when you select a blueprint.
- **Versions:** `story_pieces_1 → _2`, `story_units_1 → _2`, `highlights_1 → _2`, `icon_keywords_1 → _2`, `infographic_1 → _2` are edited in place. Earlier versions are not kept, because no step compares them. The exception is the infographic, which has an Undo stack. For `style`, every model suggestion (`style_1`) is kept in `styleHistory` as clickable chips, because process 4 is a loop and users may want to go back to an earlier round. The current, human-edited style is `style_2`.
- **Process 4 input:** the refresh is built from the latest model suggestion (`style_1`), not the user-edited style, plus `story_pieces`, as the expression specifies. The new suggestion replaces the editable style.
- **Staleness:** if the story is edited after the visuals were generated, a warning appears in the Visuals tab. Nothing downstream is cleared automatically.

## Data formats (all in `shared/types.ts`)

- `story_pieces`: `{id: "p1", title, text}`. The validator renumbers IDs.
- `story_links`: `{edges: [{from, to, relation}]}`. Edges that point to unknown pieces, or from a piece to itself, are dropped.
- `story_units`: `{id: "u1", pieceId, text}`, about 1–3 per piece.
- `insight_labels`: one label per unit from a fixed set: value, proportion, comparison, trend, rank, distribution, other. Unknown labels become "other".
- `highlights`: `{unitId, text}`. The text must be an exact span of the unit (enforced) and at most 6 words (enforced). There is at most one highlight per unit.
- `icon_keywords`: `{unitId, keyword}`, 1–3 words, lowercased.
- `charts`: a chart spec `{unitId, type: bar|pie|line|number|pictogram, title, data[{label,value}], valueSuffix}`. Our own SVG renderer draws it (`shared/svg.ts`), so the model never draws charts itself. The design says `[model_1 translate] → charts (visual)`. I read that as the model translating text into a chart specification, which code then renders.
- `style`: `{name, title (headline), palette[5 hex], background, textColor, fontFamily, titleFont, iconStyle: flat|outline|duotone, cornerRadius}`. Fonts are limited to 5 web-safe stacks, and the model picks them by index. I put the infographic headline inside `style`, because the design has no title representation and style is the record the model generates from the whole story.
- `refresh_request`: the literal categorical value `"refresh"`, sent by the "Suggest another style" button.
- `icons`: `{unitId, keyword, svg}`, where `svg` is inner SVG markup for a 64×64 viewBox using `currentColor`.
- `layout_rankings`: `[{templateId, templateName, score 0–1, reasons[]}]`.
- `layout_blueprints` / `layout_blueprint`: `{templateId, templateName, width 800, height, regions[{id, kind: title|piece|unit|connector, unitId?, pieceId?, x, y, w, h, x2?, y2?}]}`.
- `infographic`: `{width, height, background, elements[]}`. Elements are rect, text (with auto word-wrap), icon, chart or line.
- `svg_file`: a standalone SVG string, downloaded as `<headline>.svg`.

## Model steps (`server/steps.ts`)

- **Provider:** the Claude Code CLI, `claude -p --output-format json --model sonnet --tools "" --append-system-prompt …`. It is started with `CLAUDECODE` removed, in an empty temp directory, with the prompt on stdin. Everything goes through `callModel()` in `server/llm.ts`.
- **model_1 vs model_2:** these are separate roles in `callModel`, with separate system prompts. model_1 is told it is a JSON-only component of the authoring tool; model_2 is an "icon illustrator". Each role's CLI model can be set separately (`MODEL_1`, `MODEL_2`); both default to `sonnet`.
- **No image model:** none is available, so model_2 draws icons as SVG shapes. The output is sanitized: only basic shapes are kept, and scripts, event handlers, hrefs, text, images and style are removed.
- **Prompts:** each one asks for strict JSON and includes a schema example. JSON is pulled from fenced or prose-wrapped answers. A failed parse or validation is retried once, with the error appended to the prompt.
- **What each prompt asks for:**
  - extract story: 3–6 ordered pieces relevant to the goal, plus relation-labelled links.
  - extract units: 1–3 units of at most ~20 words per piece, each with one insight label, using definitions I wrote.
  - highlights: one verbatim key span per unit.
  - icon keywords: 1–2 concrete, drawable words.
  - charts: a mapping from insight type to chart type (proportion → pie, comparison/rank/distribution → bar, trend → line, value → number or pictogram). The prompt says to use only numbers stated in the unit.
  - style: palette, typography and headline that suit the topic, with good contrast.
  - refresh: "clearly different from the current style".
  - icons: style-dependent instructions for flat, outline or duotone.
- **Input to each prompt:** built only from the representations in the state before that step. For example, the charts prompt gets units, labels, highlights and keywords, but not the source text.

## Deterministic tools (`shared/layout.ts`, `shared/compose.ts`, `shared/svg.ts`)

- **tool_1 evaluate:** scores 6 hand-written templates: vertical timeline, card grid, sections by story piece, hub and spokes, zigzag flow, and hero number + list. The scores use content features: number of units and pieces, how sequential the story links are, how central the most-linked piece is, the share of units with a chart, the trend share, and the value/proportion share. Each score comes with plain-language reasons. The scoring weights are my own guesses.
- **tool_2 generate:** builds blueprints for the top 4 templates. Region heights are estimated from text length (an average glyph-width heuristic), plus space for a highlight and a chart.
- **tool_3 compose:**
  - Each unit becomes a tinted card (palette colour mixed 86% toward the background), with the icon at top-left, the highlight in large bold type (font size shrunk so the longest word fits), the body text, and the chart filling the rest of the card.
  - Story pieces become pill-shaped headers in palette[0].
  - Connectors are dashed lines.
- **tool_3 translate:** serializes the element list to a standalone SVG. The same renderer draws the editing canvas, so what you see is what you export.

## UI / interaction

- **Stack:** React 18 + Vite + TypeScript, an Express API, no UI library, plain CSS. Indigo accent on a slate background.
- **Persistence:** the whole state is saved to localStorage, and "New project" resets it.
- **Story tab:**
  - A source textarea and a goal input, plus a "Use sample text" button with a paragraph on renewable energy that I wrote.
  - Pieces are bordered blocks with an editable title and text and a delete button.
  - Units sit under their piece, each with a coloured label badge, inline editing and a delete button. There is no add button, because added units would have no insight label (`insight_labels_1` is not modified in the design).
  - Story links are shown as a node-link diagram: a vertical stack of pieces with labelled arcs.
- **Visuals tab:**
  - A table with one row per unit, showing the highlight marked inside the unit text, the icon keyword in an input, and a chart preview.
  - To change a highlight, you select words in the unit text and click "Use selection", so the selection happens on the text itself.
  - Charts are read-only here, because `charts_1` is unchanged by the human step.
- **Style tab:**
  - A form with name, headline, 5 colour pickers, background and text colour, corner radius slider, title and body font dropdowns, and icon style.
  - A live preview card.
  - The "↻ Suggest another style" button, with history chips.
  - An icon gallery with a "Generate/Redraw icons" button.
- **Layout tab:** cards with a wireframe thumbnail, score and reasons for each blueprint, plus a collapsible table of all template scores. Clicking a card selects the blueprint and opens the Infographic tab.
- **Infographic tab:**
  - An SVG canvas: click to select, drag to move.
  - An inspector to edit text, font size, width and colour of text; fill and size of rectangles; colour and size of icons; chart title and size; line colour.
  - Bring to front, Delete, canvas background and canvas height.
  - Undo, Recompose (with a confirmation), and Export SVG.
- **Generative output handling:** a spinner and status text while waiting, an error message on failure, and regenerate buttons ("Re-extract story", "Regenerate all", "Regenerate keywords + charts", "Suggest another style", "Redraw icons").

## Verification done

- `npm run typecheck` passes, `npm run build` passes, and `npm test` passes (10 vitest tests covering validators, SVG sanitization, layout ranking, no-overlap of blueprint regions, and compose/export).
- I ran the full pipeline against the real CLI through the API (`tests/fixture.json` is that output) and once more through a headless browser (Playwright, run from outside the repo). Every transformation was reached and the SVG was downloaded. Model steps take about 3–5 s each; icons take about 15–20 s.

## Did the design remind me of a published system?

Yes, broadly. The chain of text → story/insight extraction → highlights + icons + charts → style → ranking layout templates → blueprint → composed, editable SVG infographic matches a family of research systems for text-to-infographic authoring that I know of:

- **Text-to-Viz** (Cui et al., 2019): turns short proportion statements into infographics using templates and insight types.
- **Retrieve-then-adapt** and **template-based layout ranking** work on infographics (e.g. Qian et al.).
- More recent LLM-based infographic generators that extract "story pieces/units" and generate styles and icons.

I can't name with confidence the exact paper that uses the terms "story pieces", "story units" and "layout blueprints", so I won't guess a citation.

Choices that came from that background knowledge rather than from the design:

- The fixed **insight-type label set** (value, proportion, comparison, trend, rank, distribution). This follows the statement and insight categories in Text-to-Viz and related chart-recommendation work.
- The **mapping from insight type to chart type**, including **pictograms** (unit icons such as "3 in 10") for proportions.
- Making the **layout step a template library scored with content features**, giving `layout_rankings` as a scored list, and treating **blueprints as region rectangles** to fill with content. This matches how template-based infographic systems work. The design only says `tool_1 evaluate` / `tool_2 generate`.
- The **card-per-unit composition**: icon + highlighted number + short text + small chart. This is the visual vocabulary of the infographics those papers produce.
- Treating the **style record** as palette + fonts + icon style, and asking a second model for icons in a matching style.
