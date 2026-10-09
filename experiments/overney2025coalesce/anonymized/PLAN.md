# PLAN — System X

The design has 11 processes but no goal, no descriptions, no representation descriptions, no references and no images.
Identifiers are opaque (`r1`…`r27`). The domain below is therefore inferred from the structure alone and taken as the
default without confirmation (as instructed).

**Inferred domain:** a structured *writing assistant*. A writer fills in a **writing brief** (instruction record),
a model drafts a **document** (artifact record = title + paragraphs), and the writer improves it with targeted
rewrites, critique, theme labels, a theme map, and label-driven revision/evaluation.

## Stack (repo was empty)

- Backend: Node 20 + Express, TypeScript run with `tsx`. One function `callModel()` in `server/model.ts` wraps
  `claude -p --output-format json` (spawned with `CLAUDECODE` removed); swap provider there.
- Frontend: React 18 + Vite + TypeScript, no UI library, plain CSS.
- State: a single React reducer (`client/src/state.ts`) holding the representations; the document keeps a version history.
- Persistence: browser `localStorage` (brief, document history, labels).
- Tests: Vitest for deterministic tools (compose, translate) and output validation.

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 brief | instruction record | `{topic, genre, audience, tone, length, keyPoints}` | `shared/types.ts` `Brief` |
| r2 briefSuggestions | artifact language* | short text suggestions for improving the brief, each targeting a field | `BriefSuggestion` |
| r3 request | instruction language | free-text extra request from the writer | `state.request` |
| r4 composedPrompt | instruction language | brief + request composed into one prompt (shown, read-only) | `server/tools.ts` `composePrompt` |
| r5 document | artifact record | `{title, paragraphs:[{id,text}]}` with version history | `Doc` |
| r6 rewriteSelection | selection record | `{paragraphId,start,end,text}` | `Selection` |
| r7 alternatives | artifact language* | 3–4 rewrites of the selected span | |
| r8 chosenAlternative | selection language | chosen alternative text (editable before apply) | |
| r9 customSelection | selection record | same as r6 | |
| r10 customInstruction | instruction language | writer's own instruction for the span | |
| r11 customAlternatives | artifact language* | rewrites following r10 | |
| r12 chosenCustom | selection language | chosen custom rewrite | |
| r13 critiqueSelection | selection record | span or paragraph to critique | |
| r14 scores | evaluation record | `{clarity, coherence, concision, engagement}` 1–5 | `Scores` |
| r15 rawCritiques | evaluation language* | critique remarks | |
| r16 refinedCritiques | evaluation language* | critiques rewritten by model_2 into actionable, deduplicated advice | |
| r17 revisions | artifact record* | `{paragraphId, text, addresses}` revision proposals | `Revision` |
| r18 chosenRevision | selection record | chosen revision | |
| r19 labels | label language* | 3–7 theme labels for the document; human-editable (r19_2) | `Label {id,name}` |
| r20 assignments | label record* | `{paragraphId, labelId, strength 0–1}` | `Assignment` |
| r21 themeMap | artifact visual | SVG matrix paragraphs × labels, cell opacity = strength | `ThemeMap.tsx`, `server/tools.ts translateThemeMap` (data) |
| r22 reviseLabel | selection language | label chosen to revise toward | |
| r23 labelRevisions | artifact record* | paragraph revisions strengthening that label | `Revision` |
| r24 chosenLabelRevision | selection record | | |
| r25 evaluateLabel | selection language | label chosen to evaluate | |
| r26 labelEvaluations | evaluation record* | `{paragraphId, score 1–5, comment, suggestion}` | `LabelEvaluation` |
| r27 chosenEvaluation | selection record | | |

## Transformations (process order)

| P | step | code |
|---|---|---|
| 1 | [model_2 generate]~ brief → suggestions | `POST /api/brief/suggest` → `suggestBrief` (model_2) |
| 1 | [human modify] edit brief (loop: "Suggest again") | `BriefPanel.tsx` |
| 2 | [tool_1 compose] brief + request → prompt | `composePrompt` (tools.ts), `POST /api/compose` |
| 2 | [model_1 generate]~ prompt → document | `POST /api/draft` → `generateDraft` (model_1) |
| 3 | [human modify] direct editing | `DocumentView.tsx` paragraph editor |
| 4 | [human select] span → [model_2 generate]~ alternatives → [human select] → [human modify] | `SelectionToolbar`, `RewritePanel`, `POST /api/rewrite` |
| 5 | same with [human specify] instruction | `RewritePanel` (custom mode), `POST /api/rewrite` with instruction |
| 6 | [human select] → [model_2 evaluate]~ → [model_2 modify]~ | `CritiquePanel`, `POST /api/critique` then `POST /api/critique/refine` |
| 7 | [model_1 generate]~ revisions → select → modify | `CritiquePanel`, `POST /api/critique/revise` |
| 8 | [model_1 generate]~ labels → [model_1 assign] → [tool_2 translate] | `ThemesPanel`, `POST /api/labels`, `POST /api/labels/assign`, `translateThemeMap` |
| 9 | [human modify] labels | `ThemesPanel` label editor |
| 10 | select label → [model_1 generate]~ revisions → select → modify | `ThemesPanel`, `POST /api/labels/revise` |
| 11 | select label → [model_1 evaluate]~ → select → modify | `ThemesPanel`, `POST /api/labels/evaluate` |

model_1 = "writer" (sonnet, system prompt as author); model_2 = "editor/critic" (haiku, system prompt as editor).

## Images
None in the design.

## Open choices (defaults taken)
- Domain: writing assistant (see above).
- Layout: three columns — brief (left), document (center), tool tabs Rewrite / Critique / Themes (right).
- Human modify after every candidate selection: candidate opens in an editable box, writer edits then "Apply".
- Document versions kept with Undo/version list.
