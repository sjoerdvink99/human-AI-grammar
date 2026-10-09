# NOTES — decisions the design did not determine

The design fixed the seven processes, their representations and actors, and one-line descriptions. It had no
references and no images. Everything below was my choice.

## Stack and libraries
- **Vite + TypeScript, no UI framework** on the frontend. Express 5 on Node (run with `tsx`) for the backend.
  Vitest for unit tests. Playwright (not a project dependency) for the browser walkthrough.
- **No rich-text library** (no ProseMirror/TipTap/Slate). Instead there is a hand-managed `contenteditable="plaintext-only"`
  surface that renders from a typed segment model and serializes back into it on every input.
- **Persistence**: browser `localStorage` (one JSON blob). No accounts, no server database, a single document.

## Data formats
- `document` is an ordered list of segments: `{kind:'text'}`, `{kind:'var', setId}` (a variation segment), and
  `{kind:'draft', draftId}` (an in-progress @ai suggestion). In the DOM, chips count as one "character" when selections
  are mapped to positions.
- `variations` is `VariationSet{ id, variations[], activeId }`. Each `Variation` has `source` ∈ original | manual | ai,
  plus the instruction that produced it (ai) or the alternative it was cloned from (manual).
- `modifier` is `{ id, label, instruction }`.
- The draft keeps every round (`candidates[]` with the prompt that made each one), so you can compare rounds of the
  "revise prompt and regenerate" loop.
- Document versions (`document_1…5`) are not kept as snapshots. Only the current document exists. Variations are what
  keep the earlier wordings.

## Interaction details
- **@ai trigger**: `@ai <instruction>` at the start of a line or after whitespace, finished by **Enter**. The typed
  text is replaced by an inline draft widget that has an editable prompt, Regenerate, ‹ › to browse rounds,
  Accept and Discard. Enter in the prompt field regenerates. Esc discards. Generation starts at once on Enter.
- **Accepting** inserts the shown candidate as plain text where the `@ai` text was, and puts the caret after it.
- **Creating variations**: a floating "Create variations" button appears above any non-empty selection that lies inside
  plain text. Selections that overlap an existing variation segment are refused, so variations cannot nest.
- **Variation segments** are non-editable highlighted chips with a superscript count. You edit their text only in the
  sidebar, never directly in the document.
- **Cloning**: the toolbar's "Clone" copies the *original* (as the design says). Each sidebar card also has a Clone
  button that copies that card.
- **Pop-up toolbar** (shown when you click a chip) holds an alternative pill for each variation. Hovering a pill shows it
  in place in the document (purple preview style), and clicking makes it the shown version. It also holds saved command
  buttons, which apply to the *shown* alternative, and a link to write a new command.
- **Sidebar**: variation cards (hovering previews in the document, "Show in document" chooses), a "Revise with AI"
  instruction box, and the list of AI commands. Clicking or focusing a card makes it the **target** for AI commands
  (target_text). By default the target is the shown alternative.
- **AI results are added but not shown automatically**. This follows the design: `document_5` stays unchanged through
  processes 5 and 6.
- **Process 5 order**: modify first, then generate the label, as the design orders it. If generating the label fails,
  a placeholder label (the first three words of the instruction) is saved, which the user can edit in process 7.
- **Process 7**: an inline edit form with a label and an instruction. Empty values are rejected. Commands cannot be
  deleted, because the design has no such step.
- Loading states: the draft widget shows a spinner, the variation chip pulses, and pending cards and toolbar pills show
  spinners. Errors appear in the draft widget or as a toast.

## Layout and styling
- Two columns: a centred "paper" page with a serif font on the left, and a 360px sidebar on the right. A thin header
  shows usage hints.
- Colours: warm off-white background. Variation segments are yellow highlights with an underline, previews are purple,
  AI items are green, and the accent colour is purple.

## Model prompts (all in `server/prompts.ts`, structured output via `--json-schema`)
- **draft** (`[model generate]~`, process 1). The system prompt says: you write text inserted verbatim at the cursor,
  match the document's tone, and return only the text. The input is up to 4000 characters before the cursor, up to 1500
  characters after it, and the instruction. Schema: `{text}`.
- **modify** (`[model modify]~`, processes 5 and 6). The system prompt says: revise one segment, and the result
  replaces it in place, so it must fit the surrounding text without repeating it. The input is the segment, up to 1500
  characters before it, up to 800 characters after it, and the instruction. Schema: `{text}`.
- **label** (`[model generate]~`, process 5). The system prompt asks for a 1–4 word Title Case button label. The input
  is the instruction only. Schema: `{label}`.
- **Validation in code**: text outputs are stripped of wrapping quotes and of "Here is…" preambles, and empty output is
  rejected. Labels have quotes and trailing punctuation removed, are cut to 4 words and 32 characters, and fall back to
  the instruction's first words.
- The CLI runs with `--tools ""` (no tools), a custom `--system-prompt`, the default model (override with `MODEL`), a
  120 s timeout, and the prompt sent on stdin.

## Known limitations
- `contenteditable` behaviour has only been checked in Chromium.
- There is no undo for structural operations (creating a set, accepting a draft) beyond the browser's text undo.
- When a variation segment is deleted from the document, its set stays in storage, orphaned.

## Did the design remind me of a published system?
Yes. The combination of variation segments, in-place hover comparison, a variations sidebar, `@ai` inline drafting and
reusable AI "command buttons" with model-generated labels strongly resembled **ABScribe** (Reza et al., CHI 2024,
"ABScribe: Rapid Exploration & Organization of Multiple Writing Variations in Human-AI Co-Writing Tasks using Large
Language Models"). As I remember it, that system has "Variation Fields", a "Popup Toolbar" with hover previews, a
"Variation Sidebar", "AI Modifiers" turned into reusable buttons, and an `@ai` drafting trigger.

Choices that came from that memory rather than from the design:
- Calling the buttons "AI commands" and showing them in the pop-up toolbar as well as the sidebar. The design only says
  "pop-up toolbar" for hover comparison and does not say where the buttons live.
- Showing variation segments as highlighted inline fields with alternatives listed in a toolbar that appears on click.
- Ending the `@ai` trigger with Enter.

I did not use any visual details, naming of UI elements beyond these, or code from that system. The layout, colours,
data model, prompts, validation and the "target" concept for choosing which alternative a command applies to are my
own.
