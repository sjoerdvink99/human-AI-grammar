# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Only the nine expressions constrain the build. I read them as an **AI-assisted qualitative coding
workbench** (a researcher codes text documents against a codebook, with model-suggested coded spans that
the researcher reviews). Every identifier below is my interpretation; they are listed in NOTES.md as
undetermined decisions.

Defaults chosen without waiting for confirmation (per the experiment instructions):

| Open choice | Default |
| --- | --- |
| Domain | Qualitative coding of interview/feedback documents against a fixed codebook |
| Stack | Node 20 + Express (TypeScript via `tsx`) backend, React + Vite + TypeScript frontend, Vitest |
| Model provider | Local Claude Code CLI (`claude -p --output-format json --json-schema …`, `CLAUDECODE` removed), behind `callModel()` in `server/llm.ts` |
| model_1 vs model_2 | model_1 = `haiku` (fast scorer), model_2 = `sonnet` (extractor/coder), separate system prompts |
| Persistence | One JSON file `data/store.json` on the server (seeded with sample documents + codebook) |
| Layout | Three columns: documents + codebook (left), document reader (centre), suggestion review (right) |

## Representations

| id | type (TS) | contents | file |
| --- | --- | --- | --- |
| r1 `documents` | `Doc[]` | corpus of text documents `{id,title,text}` | `shared/types.ts`, `data/seed.ts` |
| r2 `codebook` | `Codebook` | `{name, codes:[{id,name,definition,example}]}` — the fixed category set | same |
| r3 `document` | `Doc` | the selected document | `client/src/App.tsx` state `documentId` |
| r4 `documentCodes` | `CodeId[]` | document-level codes assigned by the human | `Store.documentCodes` |
| r5 `selectedCode` | `CodeId` | code chosen from the codebook | `App` state |
| r6 `codeDefinition` | `string` | definition extracted from codebook | `tools.extractCodeEntry` |
| r7 `codeExample` | `string` | example extracted from codebook | same |
| r8 `salience` | `number[]` | per-sentence 0–1 "codeability" scores from model_1 | `pipeline.ts` |
| r9 `candidateSpans` | `string[]` | verbatim spans extracted by model_2 | `pipeline.ts` |
| r10 `spanCodes` | `CodeId[]` | code per span (model_2) | `pipeline.ts` |
| r11 `spanConfidences` | `number[]` | confidence per span (model_2) | `pipeline.ts` |
| r12 `suggestions` | `Suggestion[]` | `{id,text,start,end,codeId,confidence}` | `tools.composeSuggestions` |
| r13 `activeSuggestion` | `Suggestion` | the suggestion under review | `App` state |
| r14 `verdict` | `'accept'\|'reject'` | human judgement of r13 | `Store.verdicts` |
| r15 `appliedCode` | `CodeId \| 'none'` | document label derived from r13 + r14 | `tools.assignAppliedCode` |
| r16 `selectedPhrase` | `Span` | phrase selected inside the suggestion text | `App` state |
| r17 `phraseMap` | SVG | where the phrase occurs across the document | `tools.translatePhraseMap` + `PhraseMap.tsx` |
| r18 `editedPhrase` | `Span` | phrase after the human adjusts its boundaries | `ExcerptEditor.tsx` |
| r19 `excerpt` | `Excerpt` | saved quotation `{docId,text,start,end}` | `tools.composeExcerpt` |
| r20 `relatedPassages` | `string[]` | other sentences of r3 sharing terms with r13 | `tools.composeRelatedPassages` |
| r21 `passageVerdicts` | `('applies'\|'not')[]` | human judgement of each related passage | `Store.passageVerdicts` |
| r22 `chosenCode` | `CodeId` | code picked from r4* ∪ codes in r12* | `App` state |
| r23 `manualSpan` | `Span` | text the human highlights in the document | `DocumentView.tsx` |
| r24 `codedSegment` | `Segment` | `{docId,codeId,text,start,end,source:'manual'}` | `tools.composeSegment` |

## Transformations

| process | step | implementation |
| --- | --- | --- |
| 1 | human select r1* → r3 | document list click (`DocumentList.tsx`) |
| 1 | human assign → r4* | code toggle chips above the document (`DocCodes.tsx`) → `PUT /api/documents/:id/codes` |
| 2 | human select r2 → r5 | codebook list click (`Codebook.tsx`) |
| 2 | tool extract → r6, r7 | `extractCodeEntry()` in `server/tools.ts`, `GET /api/codebook/:codeId` |
| 3 | model_1 translate r3 → r8 | `scoreSalience()` in `server/pipeline.ts` |
| 3 | model_2 extract → r9* | `extractSpans()` |
| 3 | model_2 assign → r10*, r11* | `assignCodes()` |
| 3 | tool compose → r12* | `composeSuggestions()` in `server/tools.ts`; trigger: "Suggest codes" button, `POST /api/documents/:id/suggest` |
| 4 | human select r12* → r13 | click a suggestion card / highlight |
| 4 | human evaluate → r14 | Accept / Reject buttons → `POST /api/suggestions/:id/verdict` |
| 5 | tool assign → r15 | `assignAppliedCode()` run server-side on each verdict |
| 6 | human select → r16 | select text inside the active suggestion's quote |
| 6 | tool translate → r17 | `translatePhraseMap()` → SVG strip |
| 7 | human modify r16 → r18 | boundary nudge controls (±word) in `ExcerptEditor.tsx` |
| 7 | tool compose → r19 | `composeExcerpt()`, `POST /api/excerpts` |
| 8 | tool compose → r20* | `composeRelatedPassages()`, `GET /api/suggestions/:id/related` (shown once r14 exists) |
| 8 | human evaluate → r21* | Applies / Doesn't apply per passage |
| 9 | human select → r22 | code picker listing r4* ∪ r12* codes |
| 9 | human select → r23 | highlight text in the document |
| 9 | tool compose → r24 | `composeSegment()`, `POST /api/segments` |

No steps were added beyond the design.
