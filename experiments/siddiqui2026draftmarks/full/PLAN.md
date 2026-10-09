# PLAN — System X (provenance-visualizing co-writing tool)

Design: `design.json` (5 processes, no references, no images).

## Stack (repository was empty)
- Frontend: Vite + React + TypeScript, **Lexical** editor (`lexical`, `@lexical/react`) — the design names tool_1 as a "Lexical-based editor history and provenance tracker".
- Backend: Node + Express (TypeScript via `tsx`), JSON-file persistence in `data/`.
- Models: local Claude Code CLI (`claude -p --output-format json`, CLAUDECODE unset), behind one function `callModel()` in `server/llm.ts`.

## Representations

| id | type | contents | file |
|---|---|---|---|
| draft | `language` artifact | Lexical editor state (JSON) + plain text | `src/writer/Editor.tsx`, `shared/types.ts` (`DocumentRecord.draft`) |
| prompt | `language` instruction | string the author types in the AI panel | `shared/types.ts` (`Interaction.prompt`) |
| ai_output | `language` artifact | generated text; every generation kept with status `inserted / discarded / pending` | `Interaction.outputs[]` |
| editor_history | `graph` artifact | nodes: prompt, ai_output, passage, edit-snapshot; edges: prompted→, regenerated→, inserted-as→, revised-to→ | `server/tool1_history.ts` (`EditorHistory`) |
| reader_role | `categorical` instruction | `teacher | academic_reviewer | general_reader` | `shared/types.ts` (`ReaderRole`) |
| relevant_traces | `graph` artifact | subset of history nodes/edges filtered per role (trace = one interaction + its passage) | `server/tool2_traces.ts` |
| feedback_labels | `categorical` label * | per trace, one of a fixed set (`generation, paraphrase, polish, expansion, ideation, critique, summary`) | `server/model2_feedback.ts` |
| encoding_labels | `categorical` label * | per trace, mark types: `masking_tape, smudge, eraser_crumbs, residual_glue` | `server/tool2_traces.ts` |
| process_schema | `graph` artifact | nested: document → paragraphs → spans → marks (+ margin glue, summary) | `shared/types.ts` (`ProcessSchema`) |
| annotated_document | `visual` artifact | the rendered document with marks drawn over spans | `src/reader/AnnotatedDocument.tsx` |
| prompt_mark / revision_mark / annotation_target | `spatial` selection | the clicked mark (trace id + mark type + DOM position) | `src/reader/AnnotatedDocument.tsx` state |
| rationale | `language` artifact | writer's explanation, stored on the interaction | `Interaction.rationale` |

## Transformations

| process | actor op | implementation |
|---|---|---|
| 1 | human specify | AI panel prompt textarea (`src/writer/AiPanel.tsx`) |
| 1 | model_1 generate ~ | `POST /api/generate` → `server/model1_generate.ts`; loading state, regenerate, discard, insert |
| 1 | human modify | editing in Lexical; inserted AI text is a `ProvenanceTextNode` carrying `interactionId/outputId` |
| 1 | tool_1 extract | `server/tool1_history.ts` `extractHistory()` on every autosave (editor-state snapshots versioned) |
| 2 | (trigger) reader opens doc, picks role | `src/reader/ReaderView.tsx` |
| 2 | tool_2 select | `selectRelevantTraces()` |
| 2 | model_2 assign | `assignFeedbackLabels()` (teacher + academic reviewer only — "when applicable"); validated against enum, cached by trace content hash |
| 2 | tool_2 assign | `assignEncodings()` |
| 2 | tool_2 compose | `composeSchema()` |
| 2 | tool_3 translate | `AnnotatedDocument` React renderer |
| 3 | human select → tool_3 extract → translate | click eraser crumb → prompt ghost text inline |
| 4 | human select → tool_3 extract → translate | click masking tape / residual glue → earlier/discarded AI text exposed |
| 5 | human select → human generate → tool_2 modify → tool_3 translate | writer "annotate" mode in preview; `POST /api/docs/:id/rationale` → `modifySchemaWithRationale()`; blue ghost text beside prompt |

## Open choices (defaults taken)
- Persistence: JSON files. Layout: writer page (editor + AI side panel), reader page (role chooser + annotated doc). Mark visuals: CSS/SVG textures. Details in NOTES.md.
