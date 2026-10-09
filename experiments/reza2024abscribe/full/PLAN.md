# PLAN — System X (variation-aware AI writing editor)

Design loaded from `design.json`: 7 processes, no references, no images.
Repository was empty, so a minimal stack is proposed and (per the experiment instructions) the default is taken without waiting.

## Stack (default taken)

- **Frontend**: Vite + TypeScript, no UI framework. The editor is a hand-managed `contenteditable` surface whose DOM is serialized to and rendered from a typed segment model (a framework fighting contenteditable is more trouble than help here).
- **Backend**: Node + Express (run with `tsx`). Serves `/api/*` and the built frontend.
- **Model provider**: one function `callModel()` in `server/model.ts` that spawns `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the env. Swap provider by replacing that function.
- **Persistence**: browser `localStorage` (document, variation sets, modifiers). No server DB.
- **Tests**: Vitest for the document model and output validation.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| document | `DocSegment[]` (text runs + variation-segment refs + draft widget ref) | the text the writer composes | `src/model.ts` |
| draft_prompt | `Draft.prompt: string` | inline `@ai` instruction at a position | `src/model.ts` |
| draft_candidate | `Draft.candidates: string[]`, `Draft.index` | model suggestion(s) for that position; earlier rounds kept | `src/model.ts` |
| accepted_text | `string` passed to `acceptDraft()` | the suggestion accepted | `src/model.ts` |
| selected_text | DOM `Range` → `{start,end}` offsets in a text segment | segment the writer selects | `src/editor.ts` |
| original_variation | `Variation{source:'original'}` | original wording kept as first alternative | `src/model.ts` |
| variations | `VariationSet{id, variations: Variation[], activeId}` | alternatives for one segment | `src/model.ts` |
| chosen_variation | `activeId` / hover preview id | alternative shown in the document | `src/model.ts`, `src/editor.ts` |
| target_text | `Variation` the command is applied to (active one, or the one picked in the sidebar) | | `src/main.ts` |
| modifier_instruction | `string` from the command input | how to revise | `src/main.ts` |
| generated_variation | `Variation{source:'ai'}` | model-produced alternative | `src/model.ts` |
| modifier_label | `string` (≤ 4 words, ≤ 32 chars, validated) | short button label | `server/prompts.ts` |
| modifier | `Modifier{id,label,instruction}` | reusable AI command button | `src/model.ts` |

## Transformations

| # | step | function / component | file |
| --- | --- | --- | --- |
| P1 | human specify | type `@ai …` + Enter → `startDraft()` | `src/editor.ts` |
| P1 | model generate~ | `POST /api/draft` → `draftText()` | `server/prompts.ts` |
| P1 | human modify (loop) | edit prompt in draft widget → Regenerate | `src/editor.ts` |
| P2 | human select | Accept / Discard buttons on draft widget | `src/editor.ts` |
| P2 | tool compose | `acceptDraft()` inserts at the position | `src/model.ts` |
| P3 | human select | select text → floating "Create variations" button | `src/editor.ts` |
| P3 | tool modify | `createVariationSet()` wraps segment, original kept | `src/model.ts` |
| P3 | tool expand | `cloneVariation()` ("Clone") | `src/model.ts` |
| P3 | human modify | edit textarea per alternative in sidebar → `editVariation()` | `src/main.ts` |
| P4 | human select | hover preview in popup toolbar / sidebar, click | `src/editor.ts`, `src/main.ts` |
| P4 | tool modify | `chooseVariation()` sets active | `src/model.ts` |
| P5 | human select | pick variation segment (+ alternative) | `src/main.ts` |
| P5 | human specify | "Custom instruction" input | `src/main.ts` |
| P5 | model modify~ | `POST /api/modify` → `modifyText()` | `server/prompts.ts` |
| P5 | tool compose | `addVariation()` (source ai) | `src/model.ts` |
| P5 | model generate~ | `POST /api/label` → `labelInstruction()` | `server/prompts.ts` |
| P5 | tool compose | `addModifier()` → button | `src/model.ts` |
| P6 | human select | select segment, click command button | `src/main.ts` |
| P6 | model modify~ | `POST /api/modify` | `server/prompts.ts` |
| P6 | tool compose | `addVariation()` | `src/model.ts` |
| P7 | human modify | edit dialog for a command → `updateModifier()` | `src/main.ts` |

## Images
None in the design.

## Open choices (defaults taken)
- Layout: document editor centre, variations sidebar right, command buttons in sidebar and pop-up toolbar.
- Persistence: localStorage.
- Model: Claude Code CLI default model, structured output via `--json-schema`.
- Variation segments shown as highlighted non-editable inline chips; their text is edited in the sidebar.
