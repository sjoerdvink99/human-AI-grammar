# PLAN — implementing "System X" from design.json

The design gives only anonymised identifiers (r1…r17), no goal, no descriptions,
no representation descriptions, no references and no images. Every semantic
interpretation below is therefore my own default (recorded again in NOTES.md).

## Chosen interpretation (recommended default, taken without waiting)

**Analogy Studio** — a tool for explaining a concept to a particular reader with
analogies. Two input texts (a concept and a reader profile) drive an overview,
a batch of model-critiqued analogy candidates, a review queue in which each
candidate is rated and refined, and a final composed explainer rendered as a
poster image.

## Representations

| id | role / medium | contents (my interpretation) | file |
| --- | --- | --- | --- |
| r1 `concept` | artifact language | the concept / source passage to explain | `src/types.ts`, `InputsPanel.tsx` |
| r2 `audience` | artifact language | description of the reader (background, familiar domains) | same |
| r3 `overview` | artifact language | plain-language overview of r1 for r2 | `OverviewPanel.tsx` |
| r4 `overviewCritique` | evaluation language | human critique of r3 | `OverviewPanel.tsx` |
| r5 `overviewInstruction` | instruction language | human note/instruction about r3 (stored; no later step consumes it) | `OverviewPanel.tsx` |
| r6 `candidates*` | artifact language (collection) | analogy candidate texts | `CandidatesPanel.tsx` |
| r7 `candidateCritiques*` | evaluation language (collection) | model critique per candidate (paired 1:1 with r6) | same |
| r8 `current` | artifact language | candidate text currently under review | `ReviewPanel.tsx` |
| r9 `currentCritique` | evaluation language | its critique | same |
| r10 `analogyRecord` | artifact record | structured analogy `{title, sourceDomain, explanation, mappings[{source,target}], limitations}`; versioned per refinement round | same |
| r11 `rating` | evaluation numeric | human 1–5 rating of current r10 | same |
| r12 `refineInstruction` | instruction language | human instruction for revision | same |
| r13 `refinePrompt` | instruction language | prompt composed by tool from r1,r2,r8,r9,r10,r11,r12 | `server/tools.ts` |
| r10_2 | artifact record | r10 annotated with the round's rating & instruction (history entry) | `src/tools.ts` |
| r14 `chosen` | artifact language | text of the record version the human selects as final | `ReviewPanel.tsx` |
| r15 `kept*` | artifact language (collection) | accepted analogies | `KeptPanel.tsx` |
| r16 `explainer` | artifact language | final explainer composed from r3 + r15 | `ExplainerPanel.tsx` |
| r17 `poster` | artifact visual | deterministic SVG poster rendered from r3 + r16 | `src/tools.ts` (`renderPoster`) |

## Transformations

| process | step | actor/op | implementation |
| --- | --- | --- | --- |
| P1 | r1+r2 → r3 | model generate ~ | `POST /api/overview` → `generateOverview` (server/model.ts) |
| P1 | → r4 | human evaluate | critique textarea in OverviewPanel |
| P1 | → r5 | human specify | instruction textarea in OverviewPanel |
| P2 | r1+r2 → r6*,r7* | model generate ~ | `POST /api/candidates` → `generateCandidates` |
| P3 | r6*,r7* → r8,r9,r10 | tool select | `selectNextCandidate` (src/tools.ts): next unreviewed item in queue |
| P3 | → r11 | human evaluate | 1–5 star buttons |
| P3 | → r12 | human specify | instruction textarea |
| P3 | → r13, r10_2 | tool compose | `composeRefinement` (src/tools.ts) + prompt builder `buildRefinePrompt` (server) |
| P3 | → r10 (loop) | model modify ~ | `POST /api/refine` → `refineAnalogy`; "Refine again" loops; all rounds kept |
| P3 | → r14 | human select | pick one version from round history ("Keep this version") |
| P3 | → r15* | tool compose | `addToKept` (src/tools.ts) |
| P4 | r3 + r15* → r16 | model compose ~ | `POST /api/explainer` → `composeExplainer` |
| P4 | → r17 | tool compose | `renderPoster` (src/tools.ts) — SVG, downloadable |

All model steps go through one function, `callModel(prompt)` in
`server/provider.ts`, which spawns `claude -p --output-format json` with
`CLAUDECODE` removed from the environment.

## Open choices and defaults

- Stack: Vite + React + TypeScript frontend, Express (tsx) backend, zod validation, vitest.
- Persistence: browser localStorage (single session), JSON export.
- Layout: two-column workspace; left = inputs + overview, right = tabs for candidates/review/kept/explainer.
- Number of candidates: 5. Rating scale: 1–5.
- Processes are triggered by explicit buttons; P3 starts when candidates exist; P4 needs r3 and ≥1 kept item.

No images in the design; nothing to map.
