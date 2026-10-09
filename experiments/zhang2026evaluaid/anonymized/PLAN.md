# PLAN — implementing "System X" from design.json

The design has no goal, no descriptions, no representation descriptions, no
references and no images. Every identifier is opaque (`r1` … `r25`). The domain
below is **inferred from the structure** and the recommended default was taken
without waiting for confirmation (per the experiment instructions).

## Inferred domain: a review workspace for evaluating a pool of documents against a rubric

Reading of the structure:

* `r1` (artifact record) + `r2` (artifact language)* — a structured rubric /
  review form and a pool of submitted documents.
* model decomposes them into `r3` instruction language* — review questions
  ("aspects") — and extracts `r4` selection language* — verbatim evidence spans
  in the documents for each question.
* the human then picks one document (`r5`), one question (`r6`) and sees
  visualisations of the evidence (`r7`, `r8`); picks a passage (`r9`) and compares
  it with the rest of the pool by vectors (`r10`, `r11` → `r12` → `r13`); asks for an
  explanation (`r14`); scores the document on the rubric (`r15`); and finally
  writes a review from marked strengths/weaknesses, a recommendation and a bank
  of example reviews (`r16` … `r25`).

## Stack (repository was empty)

* Node 20 + Express backend (`server/`), no build step.
* Vanilla ES-module frontend (`public/`), SVG for visuals.
* Persistence: one JSON file `data/state.json` (created on first run; seeded with sample data).
* Models: `server/model.js#callModel()` — the single provider function; spawns
  `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed.
* Tests: `node --test` for deterministic tools and validators.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 rubric | artifact record | `{title, criteria:[{id,name,description,scale:{min,max}}]}` | server/store.js, public/app.js (rubric editor) |
| r2 documents* | artifact language | `[{id,title,text}]` submissions | store.js; sidebar list |
| r3 aspects* | instruction language | `[{id,criterionId,question}]` review questions | store.js; sidebar list |
| r4 evidence* | selection language | `[{id,docId,aspectId,quote,start,end}]` verbatim spans (validated as substrings) | store.js |
| r5 document | artifact language | the selected document (`ui.docId`) | app.js state |
| r6 aspect | selection language | the selected question (`ui.aspectId`) | app.js state |
| r7 evidenceView | artifact visual | document rendered with highlighted evidence | public/tool1.js |
| r8 evidenceMap | artifact visual | SVG minimap: rows = aspects, ticks = evidence positions | public/tool1.js |
| r9 passage | artifact language | text the human selects in the document | app.js state |
| r10 passageVector | artifact numeric | vector over fixed facets | server/model2.js |
| r11 documentVectors* | artifact numeric | one vector per document | server/model2.js |
| r12 similarities* | artifact numeric | cosine similarity per document | server/tools.js (tool_2) |
| r13 similarityChart | artifact visual | sorted bar chart | public/tool1.js |
| r14 explanation | artifact language | model explanation of the passage in context | server/model1.js |
| r15 scores* | evaluation numeric | one score per rubric criterion | store.js; Scores tab |
| r16 reviewBank* | artifact language | example reviews `{id,recommendation,text}` | store.js; Review tab |
| r17 strengths* | selection language | spans marked as strengths | app.js state |
| r18 weaknesses* | selection language | spans marked as weaknesses | app.js state |
| r19 recommendation | instruction categorical | accept / minor revision / major revision / reject | Review tab buttons |
| r20 exemplars* | artifact language | matched bank reviews | server/tools.js (tool_3) |
| r21 drafts* | artifact language | 3 candidate review drafts | server/model1.js |
| r22 review (r22_1 → r22_2) | artifact language | chosen draft, then human edit; both kept | app.js state |
| r23 editScore | evaluation numeric | share of the text changed by the human | public/tool1.js |
| r24 verdict | evaluation categorical | approve / reject | Review tab buttons |
| r25 finalReview | artifact language | exported review, saved and downloadable | server (tool_1 execute endpoint) + tool1.js |

## Transformations

| process | step | function | file |
| --- | --- | --- | --- |
| P1 | [model_1 decompose]~ r1+r2 → r3 | `decomposeAspects` | server/model1.js |
| P1 | [model_1 extract] → r4 | `extractEvidence` (+ substring validation) | server/model1.js |
| P2 | [human select] r2 → r5 | document list click | public/app.js |
| P2 | [human select] r3 → r6 | aspect list click | public/app.js |
| P2 | [tool_1 translate] → r7 + r8 | `renderEvidenceView`, `renderEvidenceMap` | public/tool1.js |
| P3 | [human select] r5 → r9 | text selection in document view | public/app.js |
| P3 | [model_2 translate] → r10 + r11 | `embedTexts` | server/model2.js |
| P3 | [tool_2 match] → r12 | `cosineMatch` | server/tools.js |
| P3 | [tool_1 translate] → r13 | `renderSimilarityChart` | public/tool1.js |
| P4 | [model_1 generate]~ r5+r9 → r14 | `explainPassage` | server/model1.js |
| P5 | [human evaluate] r5+r1 → r15 | Scores tab sliders | public/app.js |
| P6 | [human select] → r17*, r18* | "Mark strength / weakness" on text selection | public/app.js |
| P6 | [human specify] → r19 | recommendation buttons | public/app.js |
| P6 | [tool_3 match] r16 → r20 | `retrieveExemplars` | server/tools.js |
| P6 | [model_1 generate]~ → r21* | `draftReviews` | server/model1.js |
| P6 | [human select] → r22_1 | draft card "Use this draft" | public/app.js |
| P6 | [human modify] → r22_2 | editable textarea (r22_1 kept) | public/app.js |
| P6 | [tool_1 evaluate] → r23 | `editScore` | public/tool1.js |
| P6 | [human evaluate] → r24 | Approve / Reject buttons | public/app.js |
| P6 | [tool_1 execute] → r25 | `exportReview` + POST /api/reviews | public/tool1.js, server/index.js |

## Open choices (defaults taken)

* Provider: Claude Code CLI; model_1 = `sonnet`, model_2 = `haiku` (env-overridable).
* model_2 "translate to numeric": no embedding endpoint is available, so model_2
  scores each text on a fixed list of 24 content facets (0–1); this vector is
  swappable for a real embedding by replacing `embedTexts`.
* Layout: three columns — setup/collections left, document centre, tabs right.
* Persistence: JSON file. Sample rubric, 4 fictional submissions and 8 bank reviews seeded.
* No images in the design, so there is no image–expression mismatch to report.
