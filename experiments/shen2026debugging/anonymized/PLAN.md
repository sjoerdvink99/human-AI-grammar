# PLAN — implementing "System X" from design.json

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Only the expressions are given, so the domain has to be inferred from their structure:

- a formal artifact (`r2`, `r8`, `r10`, `r16`, `r18`) is **executed** by a tool into a visual artifact (`r9`, `r11`, `r17`, `r19`)
  and into a record (`r20`) → code that renders to an image;
- the user marks a **spatial** instruction (`r12`) on a chosen rendering together with a language comment (`r13`);
- process 1 starts from an instruction, existing code and a gallery of images, and a model *translates* them into a language instruction.

**Inferred domain (default taken): generating web UI designs (self-contained HTML/CSS pages) from a brief,
reference screenshots and optional starting code**, with several rendered variants per round, region-based feedback
on a chosen variant, iterative refinement rounds and a direct code-editing mode.

## Stack (repository was empty)

- Node 20 + Express backend (`server.js`), plain ES modules, no build step.
- Frontend: a single static page with vanilla JS (`public/`), no framework.
- Model steps: one function `callModel()` in `lib/model.js` which shells out to `claude -p --output-format json --json-schema …`
  with `CLAUDECODE` removed from the environment. Swappable provider.
- Tool steps: `lib/match.js` (TF-IDF retrieval over a local pattern library), `lib/render.js` (Playwright headless Chromium),
  `lib/compose.js` (deterministic record assembly).
- Persistence: in-memory session + PNG files in `data/` (no database).

## Representations

| id | role / medium | inferred contents | where |
|---|---|---|---|
| r1 | instruction language | user's initial request ("a landing page for a coffee roaster…") | `state.request` (public/app.js) |
| r2 | artifact formal | optional existing HTML/CSS to start from | `state.startCode` |
| r3 | artifact visual * | uploaded reference screenshots / inspiration images | `state.refImages` |
| r4 | instruction language | design brief: request translated with what is seen in references and code; editable | `state.brief` |
| r5 | artifact language * | design aspects/requirements derived from the brief (one sentence each) | `round.aspects` |
| r6 | artifact language * | design patterns from the local library matched to the aspects | `round.patterns` |
| r7 | artifact language * | variant concepts: prose design direction for each candidate | `round.concepts` |
| r8 / r16 | artifact formal * | HTML documents, one per concept | `round.variants[].code` |
| r9 / r17 | artifact visual * | screenshots of each HTML document | `round.variants[].image` |
| r10 / r18 | artifact formal | selected variant's code (r10_2 = hand-edited code) | `state.selected.code` |
| r11 / r19 | artifact visual | selected variant's screenshot | `state.selected.image` |
| r12 | instruction spatial | rectangles drawn on the screenshot (x,y,w,h in page px) | `state.regions` |
| r13 | instruction language | comment about what to change | `state.comment` |
| r14 | instruction language | revision instruction composed by the model; editable | `state.revision` |
| r15 | instruction record | `{brief, baseCode, revision, regions, round}` assembled by tool | `state.record` |
| r20 | artifact record | render report: console errors, page size, element count, overflow, render ms | `state.report` |

## Transformations

| process | step | implementation |
|---|---|---|
| P1 | [model_1 translate]~ r1+r2+r3 → r4 | `POST /api/translate` → `translateBrief()` lib/steps.js (vision-capable call, Read tool on uploaded images) |
| P1 | [human modify] r4 | editable brief textarea, "Use this brief" |
| P2/P4 | [model_2 generate]~ → r5* | `POST /api/aspects` → `generateAspects()` |
| P2/P4 | [tool_1 match] → r6* | `POST /api/match` → `matchPatterns()` lib/match.js |
| P2/P4 | [model_2 compose]~ → r7* | `POST /api/concepts` → `composeConcepts()` |
| P2/P4 | [model_2 generate]~ → r8*/r16* | `POST /api/code` → `generateCode()` (one call per concept, parallel) |
| P2/P4 | [tool_2 execute] → r9*/r17* | `POST /api/render` → `renderHtml()` lib/render.js |
| P3/P4 | [human select] → r10/r11 | click a card in the variant gallery |
| P3/P4 | [human specify] → r12 + r13 | drag rectangles on the screenshot + comment field |
| P3/P4 | [model_2 compose]~ → r14 | `POST /api/revision` → `composeRevision()` (sees screenshot + regions + code) |
| P3/P4 | [human modify] r14 | editable revision textarea |
| P3/P4 | [tool_3 compose] → r15 | `POST /api/record` → `composeRecord()` lib/compose.js; P4 loops: "Generate next round" |
| P5 | [tool_2 execute] → r20 | `POST /api/render` (report) in Code tab |
| P5 | [human modify] → r10_2 | code editor textarea, "Run" re-executes (loop) |

model_1 and model_2 are distinct configurations (separate system prompts; model_1 gets image file access, model_2 is the designer/coder).

## Open choices (defaults taken)

Domain = web UI; 3 variants per round; Playwright 1280×800 viewport full-page screenshot; no persistence; rounds kept in a history strip so earlier rounds can be compared.
The pipeline P2/P4 runs automatically step by step after the brief is accepted / record is composed, with each intermediate collection visible.
