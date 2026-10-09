# PLAN — System X

The design has no goal, no descriptions, no representation notes, no references, and no images. I inferred them from the expressions. Interpretation: a **writing editor** where the human drafts a document with AI help (P1–P2), turns spans of the document into **variation fields** holding several alternative versions (P3–P4), and asks the model to create new variations with instructions that are saved as reusable, labelled **modifiers** (P5–P7).

## Stack (default taken: no confirmation step in this experiment)

- Backend: Node 20 with `node:http` and no dependencies (`server/`). Every model step goes through `callModel()` in `server/llm.js`, which runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- Frontend: plain ES modules, HTML, and CSS served statically (`public/`), with no build step.
- Shared pure logic (document model and compose and modify tools): `public/core.js`, imported by both the browser and the `node:test` tests.
- Persistence: browser `localStorage`.

## Representations

| identifier | type | contents | where |
|---|---|---|---|
| document | artifact language | ordered segments: `{type:'text',text}` or `{type:'field',id}`; rendered in a contenteditable editor, with each field showing its active variation | `core.js` `state.document`, `app.js` editor |
| draft_prompt | instruction language | what the AI should write next | `state.draftPrompt`, draft panel textarea |
| draft_candidate | artifact language | generated continuation text; earlier rounds kept in `state.draftRounds` | draft panel |
| accepted_text | selection language | the part of the candidate the human selected, or all of it | `getAcceptedText()` |
| selected_text | selection language | a span of plain document text (it may not cross a field) | `getDocSelection()` |
| original_variation | artifact language | the selected text as it was, now variation 0 of the new field | `createField()` |
| variations | artifact language* | `field.variations: [{id,text,source,modifierId?}]` per field | `state.fields[id]` |
| chosen_variation | selection language | the index of the variation set as active | `field.active` |
| target_text | selection language | the variation that a modifier is applied to | `state.target` |
| modifier_instruction | instruction language | free-text rewrite request, e.g. "make it more formal" | variation card input |
| generated_variation | artifact language | model rewrite of target_text | `/api/modify` result |
| modifier_label | label language | a 1–3 word button label generated from the instruction | `/api/label` result |
| modifier | instruction record | `{id,label,instruction}`, reusable | `state.modifiers` |

## Transformations

| P | actor op | implementation |
|---|---|---|
| 1 | human specify | draft panel prompt textarea |
| 1 | model generate~ | `POST /api/draft` → `generateDraft()` (`server/prompts.js`) |
| 1 | human modify (loop) | edit the prompt and press "Regenerate"; earlier rounds stay listed |
| 2 | human select | select part of the candidate (or none, which takes all of it) |
| 2 | tool compose | `insertText()` at the last caret position in the document |
| 3 | human select | select a span in the editor |
| 3 | tool modify | `createField()` replaces the span with a field |
| 3 | tool expand | the field gets a variations list seeded with the original and one editable copy |
| 3 | human modify | edit variation cards; "+ blank variation" |
| 4 | human select | "Use" on a card |
| 4 | tool modify | `chooseVariation()` sets the active variation shown in the document |
| 5 | human select | "Target" a variation card |
| 5 | human specify | type an instruction in the "Ask AI…" box |
| 5 | model modify~ | `POST /api/modify` → `modifyText()` |
| 5 | tool compose | `addVariation()` |
| 5 | model generate~ | `POST /api/label` → `generateLabel()` |
| 5 | tool compose | `createModifier()` saves the record to the library |
| 6 | human select | click a modifier button on a variation card (the card is the target) |
| 6 | model modify~ | `/api/modify` with the modifier's instruction |
| 6 | tool compose | `addVariation()` |
| 7 | human modify | modifier library: edit the label and instruction inline, or delete |

## Layout

Three columns: the AI draft panel on the left, the document editor in the centre, and the variation panel for the focused field on the right. The modifier library sits under the variation panel.
