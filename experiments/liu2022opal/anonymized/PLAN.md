# PLAN — System X

The design has 19 processes, no names, no descriptions, no representation descriptions, no references and no images.
Every meaning below is therefore inferred from the structure of the expressions (roles, media, actors, connections)
and is a default I take without waiting for confirmation (as instructed).

## Interpretation

A **visual ideation workbench**: the user pastes a source text (e.g. an article or design brief). A text model
brainstorms two kinds of keywords from it — *subjects* (what to show) and *tones* (how it should feel) — which the user
can expand. The user picks keywords, combines them with prompt modifiers, style references, or composition presets,
and an image model renders candidate illustrations. A style library (built once by a text model and an
"embedding" model) can be searched by free text or matched to a keyword combination. Every generated prompt+image pair
lands on a moodboard, where the user selects images and prunes/pins them.

Model roles (all through one function `callModel()` in `server/llm.ts`, which shells out to `claude -p --output-format json`):

| Grammar actor | Role | CLI model | Output |
| --- | --- | --- | --- |
| model_1 | text brainstormer (generate, expand, describe styles) | sonnet | JSON via `--json-schema` |
| model_2 | "embedder": translates text into a fixed 12-axis style vector (non-generative scoring) | haiku | JSON vector, validated length/range |
| model_3 | image generator — no image API is available, so it produces a self-contained **SVG illustration** | sonnet | SVG text, sanitized |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 | `source: string` | pasted source text / brief | src/store.ts |
| r2 | `subjects: string[]` | subject keywords (things to depict) | src/store.ts |
| r3 | `tones: string[]` | tone/mood keywords | src/store.ts |
| r4 | `expandSubject: string` | the subject chosen for expansion | src/components/Brainstorm.tsx |
| r5 | `subjectExpansions: string[]` | related subjects | src/store.ts |
| r6 | `expandTone: string` | tone chosen for expansion | src/components/Brainstorm.tsx |
| r7 | `toneExpansions: string[]` | related tones | src/store.ts |
| r8 | `modifiers: Modifier[]` | prompt modifiers ("watercolor painting"…), user-curated, toggle active | src/store.ts |
| r9, r12, r15, r18 | `checked[list]: string[]` | keywords checked in lists r2, r3, r5, r7 | src/store.ts |
| r10, r13, r16, r19, r34, r38, r43, r46 | `string[]` | composed image prompts | src/lib/compose.ts |
| r11, r14, r17, r20, r35, r39, r44, r47, r49, r51 | `GenImage[]` (svg) | generated images | src/store.ts (board) |
| r21 | `STYLE_SEEDS: string[]` | seed art-style names | server/styles.ts |
| r22 | `string[]` | per-style description prompts | server/styles.ts |
| r23 | `string[]` | generated style descriptions | server/styles.ts |
| r24 | `StyleRecord[]` {name, description} | style library | data/library.json |
| r25 | `number[][]` | style vectors (12 axes, 0..1) | data/library.json |
| r26 | `styleQuery: string` | free-text style search | src/components/Styles.tsx |
| r27 | `number[]` | query vector | src/components/Styles.tsx |
| r28 | `StyleRecord[]` | search results (top-k) | src/store.ts |
| r29 | `combos: string[]` | keyword combinations composed from r9+r12+r15+r18 | src/lib/compose.ts |
| r30, r36, r41 | `string` | a chosen combo | src/components/Styles.tsx |
| r31 | `number[]` | combo vector | src/components/Styles.tsx |
| r32 | `StyleRecord[]` | styles matched to a combo | src/store.ts |
| r33, r37 | `string[]` | chosen style names | src/components/Styles.tsx |
| r40 | `compositions: string[]` | composition presets ("close-up", "isometric"…) | src/lib/compose.ts |
| r42 | `string[]` | chosen compositions | src/components/Styles.tsx |
| r45 | `string` | user-written subject | src/components/Quick.tsx |
| r48 | `string` | raw prompt | src/components/Quick.tsx |
| r50 | `string` | a passage to illustrate | src/components/Quick.tsx |
| r52 | `BoardItem[]` (versions kept for undo) | moodboard records {id, prompt, svg, source, pinned} | src/store.ts |
| r53 | SVG render | moodboard canvas (layout computed by `layoutBoard`) | src/components/Moodboard.tsx |
| r54 | `string[]` | items selected on the canvas (click / lasso) | src/components/Moodboard.tsx |

## Transformations (process order)

| P | step | function / component |
| --- | --- | --- |
| 1 | model_1 generate r1 → r2+r3 | `POST /api/keywords` → `generateKeywords` (server/index.ts) |
| 2/3 | human select keyword; model_1 expand → r5 / r7 | expand button in `Brainstorm.tsx`; `POST /api/expand` |
| 4–7 | human check keywords; tool compose with active r8; model_3 generate | `composeWithModifiers` (compose.ts); `generateImages` (store) → `POST /api/image` |
| 8 | tool compose r22; model_1 generate r23; tool compose r24; model_2 translate r25 | `buildLibrary` (server/styles.ts), auto-run on first request, "Rebuild" button |
| 9 | human specify query; model_2 translate; tool_2 match | `Styles.tsx` search → `POST /api/embed` → `matchStyles` (src/lib/match.ts) |
| 10 | human select combo; model_2 translate; tool_2 match | `Styles.tsx` "Match styles" |
| 11 | human select matched styles; compose; model_3 generate | `Styles.tsx` |
| 12 | human select combo + search results; compose; generate | `Styles.tsx` |
| 13 | human select combo + compositions; compose; generate | `Styles.tsx` |
| 14 | human specify subject; compose with r8; generate | `Quick.tsx` |
| 15 | raw prompt → model_3 generate | `Quick.tsx` |
| 16 | passage → model_3 generate | `Quick.tsx` (`POST /api/image` with mode `passage`) |
| 17 | tool compose r29 from checked keywords | `composeCombos` (compose.ts), recomputed on every check |
| 18 | tool compose r52 from all prompt/image pairs; tool translate → r53 | `addToBoard` (store), `layoutBoard` + `Moodboard.tsx` |
| 19 | human select on canvas; tool modify r52 → r52_2; re-render | `Moodboard.tsx` (Remove / Pin / Unpin, Undo restores earlier version) |

## Open choices and defaults

- Stack: Vite + React + TypeScript frontend, Express (run with tsx) backend, zustand store. One `npm run dev`.
- Persistence: style library in `data/library.json`; session (keywords, board) in localStorage.
- Layout: three tabs on the left (Brainstorm / Styles / Quick generate), moodboard always visible on the right.
- Image cap: at most 6 prompts per batch; server runs at most 3 CLI calls in parallel.

No steps added beyond the design.
