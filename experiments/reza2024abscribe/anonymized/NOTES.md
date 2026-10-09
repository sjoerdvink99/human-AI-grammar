# NOTES — decisions the design did not determine

The design gives only the seven expressions: no name beyond "System X", no goal, no
descriptions, no representation descriptions, no references, no images. Every item below is
my choice.

## What the system is (interpretation)

- **Domain**: a writing tool. All media are `language`, so `r1` became a text document. The design never says what kind of text. I added a sample business-update paragraph so the app can be tried immediately.
- **r2/r3 (P1)**: a "Generate text" side panel. The prompt is a free-text request, and the model sees the whole document as context (both are in the state that comes before `[model generate]`). The `[human modify]` that loops back to r1+r2 is editing the prompt and clicking *Generate again*. Every round is kept as a numbered tab so earlier rounds can be compared.
- **r4 (P2)**: the text the user selects in the generated output. If nothing is selected, the whole output is used. The `[tool compose]` step inserts it at the last caret position in the document, or at the end. It adds a space when needed.
- **r5/r6/r7 (P3)**: I read `[tool modify]` → `r1_3 + r6` as "replace the selected span with a *variation field* and keep its original text (r6)". I read `[tool expand]` r6 → r7* as "seed a list of variations". The expansion is deterministic (a tool step), so it returns `[original, copy of original]`; the copy is preselected for editing. Two items is my choice.
- **Document model**: an ordered list of segments, `{type:'text', text}` or `{type:'field', id}`. Each field stores `{id, original, variations:[{id, text, source, instruction?, label?, from?}], active}`. A selection that would cross a field boundary is rejected.
- **r8 (P4)**: an *In document* radio button on each variation card. `[tool modify]` sets `field.active`.
- **r9 (P5/P6)**: clicking a variation card selects it (blue outline). This is separate from which variation is shown in the document (r8).
- **r10/r11 (P5)**: a one-line instruction field under the variations. The design has `[tool compose]` follow the model output directly, with no human review step, so a rewrite is appended to the list right away (no accept/reject). The user can delete it (✕) or ignore it. While the call runs, a spinner card is shown.
- **r12/r13 (P5)**: after the rewrite, a second model call names the instruction. The output is validated to at most 4 words and 32 characters, with no quotes or trailing punctuation; if the model returns nothing usable, the first words of the instruction are used. The tool compose then builds the record `{id, label, instruction}`. The design has a single `r13`, but since every P5 run produces one, I keep them as a **library** of records ("AI modifiers"). The same instruction is not saved twice: if it was saved before, the existing label is reused and no second label call is made.
- **P6**: clicking a modifier button applies its instruction to the selected variation. It uses the same `modifyVariation` prompt as P5. The result is tagged with the modifier's label.
- **P7**: ✎ opens an inline form to edit the label and instruction. I also added Delete and Cancel.
- **Additions beyond the design** (kept small, no new model or tool steps): delete a variation; "Keep shown variation & remove field", which turns a field back into plain text; a Reset button; clicking a field in the document opens its variations.

## Layout and styling

- Three columns: Generate (left), Document (centre), Variations + AI modifiers (right). Top bar with a live status line.
- The document uses a serif font in a `contenteditable="plaintext-only"` editor (falling back to `true`). Fields are non-editable yellow highlighted spans, with a superscript count drawn by CSS `::after`, so the count is not part of the text.
- UI chrome uses the system sans-serif font. The accent is indigo, model-made variations get a green tag, and a new variation briefly flashes green.

## Stack, data, persistence

- Node ≥ 18 with no dependencies: an `http` server (`server/index.js`) and a vanilla ES-module frontend (`public/`). Tests use `node --test`.
- State is saved to `localStorage` (`system-x-state-v1`). There is no server-side storage.
- API: `POST /api/generate {document, prompt} → {text}`, `POST /api/modify {text, instruction, document} → {text}`, `POST /api/label {instruction} → {label}`. Inputs are capped at 50k characters.

## Model provider and prompts

- `callModel(prompt, {system})` in `server/model.js` is the only provider function. It runs `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …` with `CLAUDECODE` removed from the environment, sends the prompt on stdin, and reads the `result` field. It has a 120 s timeout. Optional `CLAUDE_MODEL`.
- Prompts are in `server/operations.js`:
  - **generate**: system "writing assistant embedded in a text editor… output only the requested text". The user message is `<document>…</document><request>…</request>`.
  - **modify**: system "rewrite a passage according to an instruction; it will be substituted back in place; if a fragment, return a fragment… do not repeat words around it". The user message is `<document_context>`, `<passage>` and `<instruction>`. I added the "fragment" sentence after the walkthrough showed the model repeating a word that comes just before the passage.
  - **label**: system "name reusable text-editing instructions for a button… 1 to 3 words, Title Case". The output is then validated in code (`validateLabel`).
- Every model output goes through `cleanText`, which strips code fences and wrapping quotes, and is rejected if empty.

## Verification

- `npm run check` and `npm test` (9 tests) pass.
- A headless Chromium walkthrough against the real CLI reached every step of P1–P7 and reloaded with the state persisted (screenshot in `docs/screenshot.png`). That walkthrough ran before the "fragment" sentence was added to the modify prompt. Afterwards the unit tests were re-run, but the modify prompt was not exercised again against the live model.

## Did the design remind me of a published system?

Yes. The structure of processes 3–7 strongly reminded me of **ABScribe** (Reza et al., CHI 2024, "ABScribe: Rapid Exploration & Organization of Multiple Writing Variations in Human-AI Co-Writing Tasks"). In that system writers turn text into *variation fields* holding several variations, swap which one shows in the document, and use *AI Modifiers*: reusable buttons that an LLM creates from an instruction and names automatically, which can be edited later. As I remember it, it also has a way to insert AI-generated text from a prompt into the document, which matches P1–P2. The design gave no reference, and I did not look anything up.

Choices that came from that memory rather than from the design:

- The terms "variation field" and "AI modifier", and the overall framing of the app as exploring variations of a span.
- Reading `[tool modify]` + `[tool expand]` in P3 as "turn the selection into a field holding variations", rather than, say, splitting text into sentences.
- Reading `r12` (label) + `r13` (instruction record) as an auto-named, reusable button, and P7 as editing that button.
- Showing modifiers as a button list that applies to the selected variation.
- The side panel listing variations, with a control choosing which one appears in the document.

Choices not taken from ABScribe (as far as I recall): the three-column layout, keeping generation rounds as tabs, seeding the field with an original plus a copy, the localStorage persistence, all prompts, and the label validation rules. I do not remember ABScribe's exact UI (for example whether its variations appear in a popover by the field or in a side panel), so the layout is my own.
