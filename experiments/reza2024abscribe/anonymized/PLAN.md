# PLAN — System X

The design has no goal, description, representation descriptions, references or images.
Everything below is inferred from the seven expressions. Per the experiment instructions
the recommended defaults are taken without waiting for confirmation.

## Interpretation

A writing environment around one document (`r1`). The writer can:

1. ask a model for text from a prompt, refine the prompt and regenerate (P1);
2. select part of a generated text and insert it into the document (P2);
3. select a span in the document and turn it into a *variation field*: the span is replaced by a
   field (tool modify), its text becomes the original (`r6`), which is expanded into a list of
   variations (`r7*`) that the writer edits alongside the document (P3);
4. pick a variation to show in the document (P4);
5. select a variation, write an instruction, have a model rewrite it into a new variation;
   the model also names the instruction, and the pair is saved as a reusable modifier record (P5);
6. apply a saved modifier to a selected variation (P6);
7. edit a saved modifier (P7).

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | artifact language | the document: ordered segments, plain text and variation fields (`{type:'field', fieldId}`), each field shows its active variation | `public/state.js` (`doc`) |
| r2 | instruction language | prompt for generating text, written with the document as context | `public/app.js` (`generation.prompt`) |
| r3 | artifact language | model-generated text candidate (rounds kept in a history) | `generation.rounds` |
| r4 | selection language | the part of r3 the writer selected (or all of it) | DOM selection in the output pane |
| r5 | selection language | a span selected in the document | DOM selection in the editor |
| r6 | artifact language | the original text of that span, cut out of the document | `field.original` |
| r7 | artifact language* | variations of a field | `fields[id].variations` |
| r8 | selection language | the variation chosen to display in the document | click on a variation → `field.active` |
| r9 | selection language | the variation selected as input to a model modification | `ui.selectedVariation` |
| r10 | instruction language | free-text instruction for rewriting a variation | modifier input |
| r11 | artifact language | the model's rewritten variation | API response, appended to r7 |
| r12 | label language | short name (≤ 4 words) the model gives the instruction | API response |
| r13 | instruction record | `{id, label, instruction}` reusable modifier, kept in a library | `modifiers[]` |

## Transformations

| process | actor op | implementation | file |
| --- | --- | --- | --- |
| P1 | human specify | prompt textarea in "Generate" panel | `public/app.js` `renderGenerate` |
| P1 | model generate~ | `POST /api/generate` → `generateText(doc, prompt)` | `server/operations.js` |
| P1 | human modify (loop) | edit prompt + "Regenerate"; earlier rounds kept as tabs | `public/app.js` |
| P2 | human select | text selection inside the generated output (or whole output) | `public/app.js` |
| P2 | tool compose | `insertText(doc, caret, text)` | `public/state.js` |
| P3 | human select | text selection in the editor + "Create variations" | `public/app.js` |
| P3 | tool modify | `makeField(doc, range)` replaces span with field, returns original | `public/state.js` |
| P3 | tool expand | `expandVariations(original)` → `[original, copy]` | `public/state.js` |
| P3 | human modify | edit document and variation textareas | `public/app.js` |
| P4 | human select | click "Show in document" on a variation | `public/app.js` |
| P4 | tool modify | `setActive(field, i)` | `public/state.js` |
| P5 | human select | select a variation card | `public/app.js` |
| P5 | human specify | instruction input "Rewrite with AI" | `public/app.js` |
| P5 | model modify~ | `POST /api/modify` → `modifyVariation(text, instruction, context)` | `server/operations.js` |
| P5 | tool compose | `addVariation(field, text)` | `public/state.js` |
| P5 | model generate~ | `POST /api/label` → `labelInstruction(instruction)` | `server/operations.js` |
| P5 | tool compose | `makeModifier(label, instruction)` added to library | `public/state.js` |
| P6 | human select | select a variation card, click a modifier button | `public/app.js` |
| P6 | model modify~ | `POST /api/modify` with the record's instruction | `server/operations.js` |
| P6 | tool compose | `addVariation` | `public/state.js` |
| P7 | human modify | edit label/instruction of a modifier in the library | `public/app.js` |

All model steps go through one function `callModel()` in `server/model.js` (Claude Code CLI,
`claude -p --output-format json`, CLAUDECODE removed from env).

## Open choices and defaults taken

- Stack: Node 20, zero-dependency `http` server, vanilla ES-module frontend (repo was empty).
- Persistence: browser `localStorage` (document, fields, modifiers, generation history).
- Layout: three columns — Generate panel | document editor | variations + modifiers panel.
- Tests: `node --test` on the pure state functions and output validation.
