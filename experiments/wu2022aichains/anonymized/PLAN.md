# PLAN — implementing "System X" from design.json

The design has 9 processes, no goal, no descriptions, no representation descriptions,
no references and no images. Every identifier's meaning is therefore inferred from its
role/medium and from how processes connect. Recommended defaults were taken without waiting
(controlled experiment).

## Overall interpretation

A **writing studio** with five workspaces (tabs) in one web app:

| Workspace | Processes | Shared state |
| --- | --- | --- |
| Map → Article | P1, P2, P3, P4 | `r1` concept map (connected through r1_1) |
| Outline & Translate | P5 | — |
| Brainstorm | P6 | — |
| Code Check | P7 | — |
| Editor | P8, P9 | `r21` text (P9 continues from P8 through r21_1) |

## Stack

Repository was empty. Minimal stack: Node 20 + Express backend (ES modules, plain JS),
static HTML/CSS/vanilla-JS frontend (no build step), `node --test` for tests.
Every model step calls `callModel()` in `server/llm.js`, which shells out to
`claude -p --output-format json` with `CLAUDECODE` removed from the env. `LLM_PROVIDER=mock`
swaps in a deterministic fake for tests.

## Representations

| id | type | inferred contents | file |
| --- | --- | --- | --- |
| r1 | artifact graph | concept map `{nodes:[{id,label}], edges:[{source,target,label}]}` | public/app.js `state.map.r1` |
| r2 | artifact language | source document text (pasted) | `state.map.r2` |
| r3 | artifact language* | key points extracted from r2 that relate to concepts in r1 | `state.map.r3` |
| r4 | artifact language* | one draft passage per key point (versions kept: r4_1, r4_2) | `state.map.r4` |
| r5 | artifact language | article composed from passages (versions kept: r5_1, r5_2) | `state.map.r5` |
| r6 | instruction language | rewriting brief (audience / angle) edited by the human | `state.map.r6` |
| r7 | artifact language* | alternative passages per key point following r6 | `state.map.r7` |
| r8 | artifact language | alternative article composed from r7 | `state.map.r8` |
| r9 | instruction language | topic for an outline | `state.outline.r9` |
| r10 | artifact language* | outline section headings | `state.outline.r10` |
| r11 | artifact language* | one passage per section | `state.outline.r11` |
| r12 | artifact language* | translation of each passage (target language = UI config) | `state.outline.r12` |
| r13 | instruction language | problem statement | `state.brainstorm.r13` |
| r14 | artifact language* | short ideas | `state.brainstorm.r14` |
| r15 | artifact language* | developed pitch per idea (built from r14 only) | `state.brainstorm.r15` |
| r16 | artifact formal | source code (versions r16_1, r16_2) | `state.code.r16` |
| r17 | instruction language* | requirements the code must satisfy | `state.code.r17` |
| r18 | artifact language | plain-language explanation of what the code does | `state.code.r18` |
| r19 | instruction language* | fix instructions: requirements not met according to r18/r16 | `state.code.r19` |
| r20 | evaluation language | critique of the code against r19 | `state.code.r20` |
| r21 | artifact language | the text being written in the editor | `state.editor.r21` |
| r22 | label categorical | rhetorical move of the latest paragraph ∈ {introduction, background, argument, evidence, counterpoint, transition, conclusion} | `state.editor.r22` |
| r23 | artifact language* | candidate continuations | `state.editor.r23` |
| r24 | artifact language | chosen continuation (editable before insertion) | `state.editor.r24` |
| r25 | label categorical | genre ∈ {academic, journalistic, narrative, technical, persuasive, personal} | `state.editor.r25` |
| r26 | artifact language* | candidate titles | `state.editor.r26` |
| r27 | artifact language | chosen title | `state.editor.r27` |

## Transformations (process order)

| P | step | function (server/steps.js) / UI | 
| --- | --- | --- |
| 1 | model extract r1+r2→r3* | `extractKeyPoints` |
| 1 | model generate~ r1+r3*→r4* | `generatePassages` |
| 1 | model compose~ r1+r3*+r4*→r5 | `composeArticle` |
| 2 | human modify r4_1→r4_2 | editable passage textareas |
| 2 | model compose~ →r5_2 | `composeArticle` (previous version kept) |
| 3 | human modify r6_1→r6_2 | brief textarea |
| 3 | model generate~ r1+r3*+r6→r7* | `generateAltPassages` |
| 3 | model compose~ r1+r3*+r7*→r8 | `composeArticle` (r6 not included: not in preceding state) |
| 4 | human modify r1_1→r1_2 | graph editor (add/rename/delete nodes and edges, drag) |
| 5 | model generate~ r9→r10* | `generateOutline` |
| 5 | model generate~ r9+r10*→r11* | `generateSections` |
| 5 | model translate~ r11*→r12* | `translatePassages` |
| 6 | model generate~ r13→r14* | `generateIdeas` |
| 6 | model generate~ r14*→r15* | `developIdeas` |
| 7 | model translate r16+r17*→r18 | `explainCode` |
| 7 | model extract r16+r18+r17*→r19* | `extractUnmet` |
| 7 | model evaluate~ r16+r18+r19*→r20 | `critiqueCode` |
| 7 | model modify~ r16+r20→r16_2 | `reviseCode` |
| 8 | model assign r21→r22 | `classifyMove` |
| 8 | model expand~ r21+r22→r23* | `suggestContinuations` |
| 8 | human select r23*→r24 | click a candidate |
| 8 | human modify r24→r21 (loop) | edit and "Insert into text"; rounds kept in history |
| 9 | model assign r21→r25 | `classifyGenre` |
| 9 | model generate~ r21+r25→r26* | `suggestTitles` |
| 9 | human select r26*→r27 | click a title |

## Open choices (defaults taken)

- Provider: Claude Code CLI behind `callModel`. Persistence: browser localStorage.
- Layout: tabs per workspace; Map→Article shows graph left, document and pipeline right.
- Processes run as chains: one button per process runs all model steps in order, with per-step
  status; each step can also be re-run individually.
- Images: none in the design.
