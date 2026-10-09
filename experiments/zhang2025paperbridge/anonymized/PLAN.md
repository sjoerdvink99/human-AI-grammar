# PLAN — "System X" implementation

The design has no goal, descriptions, representation descriptions, references or images.
Its structure is: search sources → model labels them → human curates labels and selects
inspirations → two ways to reach a concept (explore many model ideas filtered for
diversity, or a directed single concept from human‑assigned attributes) → refine loops →
three ways to visualize (two model‑generated images, one model‑written copy laid out
by a template) → human selects visuals and composes a final board.

I read it as a **creative concept studio**: a person writes a search query (r1) and a
project brief (r2); the app retrieves inspiration sources, then goes from those sources
to ideas, concepts and a final visual board. This is my default (the design leaves the
domain open); I'm continuing without waiting for confirmation, as instructed.

## Stack (default)
- One Node 20 package. Backend: Express + TypeScript (run with `tsx`). Frontend: React 18 + Vite + TypeScript.
- Model provider: the local Claude Code CLI (`claude -p --output-format json --json-schema … --tools ""`,
  CLAUDECODE removed from env), behind a single function `callModel()` in `server/model.ts`.
- Validation: zod on every model output (and JSON schema passed to the CLI).
- Retrieval tool: Wikipedia search API (no key), with a small built-in offline corpus as fallback.
- Images: the CLI can't produce raster images, so `model_3 generate` asks for an SVG illustration,
  which is sanitized and shown as an image. Composition (`tool_3 compose`) is deterministic SVG templating.
- Persistence: in-memory on the client plus localStorage autosave; export the final board as SVG/PNG.
- Tests: vitest for the deterministic tools (evaluate/select/compose/sanitize/JSON parsing).

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 query | instruction language | search query for inspiration sources | `src/state.ts` (`query`) |
| r2 brief | instruction language | project brief: what is being created, for whom | `src/state.ts` (`brief`) |
| r3 sources* | artifact record | `{id,title,snippet,url,origin}` | `shared/types.ts Source` |
| r4 labels | label record | per source: `{theme, keywords[], relevance: high/medium/low}`; versions r4_1 (model) → r4_2 (human edited) | `shared/types.ts SourceLabels` |
| r5 selections* | selection record | `{sourceId, title, snippet, labels}` chosen sources | `shared/types.ts Selection` |
| r6 conceptType | instruction categorical | one of `campaign, product, story, event, service` | `shared/types.ts CONCEPT_TYPES` |
| r7 ideas* | artifact record | `{id,title,summary,rationale,sourceIds[]}` (8 generated) | `shared/types.ts Idea` |
| r8 ideaVectors* | artifact numeric | per idea 8 attribute scores 0–1 (novelty, feasibility, emotional, playful, practical, tech, social, visual) | `shared/types.ts IdeaVector` |
| r9 scores* | evaluation numeric | per idea: diversity (mean distance to others) and novelty (attribute) → combined score | `server/tools.ts evaluateIdeas` |
| r10 shortlist* | artifact record | top‑4 ideas by greedy max‑min diversity selection | `server/tools.ts selectDiverse` |
| r11 idea | artifact record | the chosen idea, editable; version history kept | `src/state.ts ideaHistory` |
| r12 refinement | instruction record | `{target: field|whole, direction: free text, keep: string[]}` | `shared/types.ts Refinement` |
| r13 attributes | label record | human-assigned `{audience, tone, keyMessage, mustInclude}` | `shared/types.ts Attributes` |
| r14 concept | artifact record | `{title, tagline, description, audience, tone, keyElements[]}`; version history kept | `shared/types.ts Concept` |
| r15 visualStyle | instruction categorical | `flat, line-art, geometric, retro, playful` | `shared/types.ts VISUAL_STYLES` |
| r16 illustration | artifact visual | model SVG illustration | `server/model.ts generateIllustration` |
| r17 visuals (r17_1/2/3) | artifact visual | composed cards: idea card, concept card, copy card | `server/compose.ts` |
| r18 copyFormat | instruction categorical | `headline, slogan, social-post, pitch, poster-text` | `shared/types.ts COPY_FORMATS` |
| r19 copy | artifact language | generated text | `server/model.ts generateCopy` |
| r20 layout | instruction categorical | `bold, minimal, quote, banner` | `shared/types.ts LAYOUTS` |
| r21 boardSelection* | selection visual | chosen visuals | `src/state.ts boardSelection` |
| r22 board | artifact visual | composed final board (grid SVG) | `server/compose.ts composeBoard` |

## Transformations (process order)

| # | step | implementation |
|---|---|---|
| P1 | [tool_1 execute] r1+r2 → r3* | `server/tools.ts searchSources` (`POST /api/search`) |
| P1 | [model_1 assign] → r4_1 | `server/model.ts assignLabels` (`POST /api/labels`) |
| P1 | [human modify] r4_1 → r4_2 | editable label cells in `SourcesView` |
| P1 | [human select] → r5* | checkboxes in `SourcesView` |
| P2 | [human specify] r6_1 | concept-type buttons in `ExploreView` |
| P2 | [model_1 generate]~ → r7* | `generateIdeas` (`POST /api/ideas`) |
| P2 | [model_2 translate] → r8* | `translateIdeas` (separate prompt / system prompt) |
| P2 | [tool_2 evaluate] → r9* | `evaluateIdeas` |
| P2 | [tool_2 select] → r10* | `selectDiverse` |
| P2 | [human select] → r11 | "Choose this idea" on shortlist cards |
| P3 | [human modify] r11_1→r11_2; [human specify] r12; [model_1 modify]~ → r11 (loop) | `RefineEditor` + `refineArtifact` (`POST /api/refine`) |
| P4 | [human specify] r6_2; [human assign] r13; [model_1 generate]~ → r14 | `DirectView` + `generateConcept` (`POST /api/concept`) |
| P5 | refine loop on r14 | `RefineEditor` + `refineArtifact` |
| P6 | [human specify] r15_1; [model_3 generate]~ r16_1; [tool_3 compose] r17_1 | `VisualizeView` + `generateIllustration` + `composeCard` |
| P7 | same for r14 → r17_2 | same |
| P8 | [human specify] r18; [model_1 generate]~ r19; [human specify] r20; [tool_3 compose] r17_3 | `VisualizeView` copy panel + `generateCopy` + `composeCopyCard` |
| P9 | [human select] r21*; [tool_3 compose] r22 | `BoardView` + `composeBoard` |

## Layout
Single-page app with a left step navigation: 1 Sources · 2 Explore ideas · 3 Direct concept · 4 Visualize · 5 Board.
Processes 2/3 and 4/5 are separate modes reachable from the same selection.
Visualize shows three panels (idea image, concept image, copy card); each produces one r17 slot.

## Images
None provided in the design.
