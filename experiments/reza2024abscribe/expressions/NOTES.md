# NOTES — decisions the design did not determine

The design gave only seven expressions. It had no goal, no descriptions, no representation definitions, no references, and no images. Everything below is my choice.

## Interpretation of the system
- **Domain**: the identifiers (document, draft, variations, modifier) suggested a writing editor. I took "document" to be free-form prose on any topic.
- **P1 loop**: the step that closes the loop is `[human modify]` back to `draft_prompt_1`. I implemented it as "edit the prompt, press Regenerate". Every round is kept in "Earlier rounds", and clicking a round restores it.
- **Draft position**: the candidate is generated for and inserted at the user's last caret position in the document. The model sees the document with a `<<CURSOR>>` marker.
- **P2 accepted_text** (`selection language`): the user can select part of the candidate to insert only that part. With no selection, the whole candidate is inserted. A space is added automatically if needed.
- **P3 tool modify / tool expand**: "modify" replaces the selected span with a variation field and keeps the span as the "original" variation. "expand" seeds the variations collection with the original plus an editable copy, so the user can start rewriting at once. Selections that overlap an existing field are rejected.
- **P3 human modify**: editing variation text, adding blank variations, and deleting variations (at least one must remain).
- **P4**: the chosen variation becomes the field's "active" variation, the one shown in the document. Fields stay fields; there is no "flatten" action because the design has none.
- **P5/P6 target_text**: I took the whole variation as the target, not a sub-span of it. The user picks it with "Target for AI" or by focusing its textarea. By default the target is the active variation, or the new blank copy right after a field is created.
- **P5 ordering**: the rewrite runs first and is added as a variation. Then a label is generated, and the modifier record `{id, label, instruction}` is created. If label generation fails twice, the label falls back to the first three words of the instruction. Instructions identical to an existing modifier's (ignoring case and spaces) reuse that modifier instead of creating a duplicate.
- **P6**: modifier buttons appear under the "Ask AI" box and apply to the targeted variation.
- **P7**: an inline-editable "Modifier library" (label and instruction), plus delete. "Delete" goes beyond the design's `modify`; I added it for basic usability.
- The "New document" button keeps the modifiers, since they are reusable across documents.

## Model prompts (server/prompts.js)
- One system prompt per model operation. Each asks for strict JSON (`{"text": …}` or `{"label": …}`). Output is parsed after stripping code fences, validated (non-empty, ≤6000 characters, label 1–3 words and ≤30 characters), and retried once on failure.
- The draft prompt gets the document with `<<CURSOR>>` plus the request. The model is told to match tone and not repeat existing text.
- The modify prompt gets the document with the field marked `[[FIELD]]`, the other existing versions (it is told to produce something different), the target text, and the instruction. The model is told to keep the result a drop-in replacement.
- The label prompt gets only the instruction and asks for a Title Case label of 1–3 words.
- Provider: `claude -p --output-format json --tools "" --system-prompt …`, with the prompt on stdin, `CLAUDECODE` unset, and a 120 s timeout. `MOCK_MODEL=1` returns canned replies.

## Stack and data
- Node 20 `http` server with no dependencies, and plain ES-module frontend with no framework or build. Pure logic lives in `public/core.js` and is shared with `node:test`.
- Document format: an array of segments `{type:'text',text}` or `{type:'field',id}`; field records hold `variations[]` and an `active` index. Linear offsets count each field as one character.
- Editor: `contenteditable` with `white-space: pre-wrap`. Fields are non-editable inline spans. Enter inserts a line break, and paste is plain text only. Zero-width spaces are added only so the caret can sit next to a field.
- Persistence: the whole state in `localStorage`. There is no server-side storage, no accounts, and no export.
- The model responses are not streamed. The UI shows spinners ("Generating…", a pending "AI is writing a variation…" card), and errors appear in a red toast.

## Layout and styling
- Three columns: AI draft (left, 300px), document (centre, serif 16px), variations and modifier library (right, 360px).
- Fields are shown with yellow highlight, an underline, and a superscript count of their variations. The focused field gets a blue outline.
- Variation cards carry a badge for their source (original, human, or AI) and show which modifier or instruction produced them. The card in the document gets a yellow background, and the targeted card a blue ring.
- AI-produced content (draft candidate, modifier buttons) uses mint green.

## Did the design remind me of a published system?
Yes. Processes 3–7 closely match **ABScribe** (Reza et al., CHI 2024, "ABScribe: Rapid Exploration & Organization of Multiple Writing Variations in Human-AI Co-Writing Tasks"). ABScribe has variation fields created from selected text, a variations panel, AI Modifiers that are turned into reusable buttons with LLM-generated labels, and an "insert AI text" draft feature. I did not consult the paper or any source; this comes from memory only.

Choices influenced by that recollection rather than by the design:
- Calling the human-selected span a "variation field", showing it highlighted inline in the document, and listing its variations in a side panel.
- Treating `modifier_label` as a short **button label** and rendering modifiers as reusable buttons, plus a modifier library where they can be edited.
- Applying modifiers to a whole variation, and adding the result as a new variation rather than overwriting the old one.
- Reading P1 as an "AI insert at cursor" feature.

Choices that differ from my memory of ABScribe, or that were my own:
- ABScribe triggers drafting with an in-document `@ai` prompt. I used a separate draft panel with prompt history.
- The three-column layout, the editable copy seeded by "expand", label validation and fallback, de-duplicating modifiers, and localStorage persistence.
