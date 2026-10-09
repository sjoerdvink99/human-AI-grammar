# PLAN — implementing "System X" from design.json

The design gives five processes with anonymous identifiers (`r1`…`r31`), no goal, no
descriptions, no representation descriptions, no references and no images. Every
identifier's meaning therefore has to be inferred from its role/medium and its position in
the flow. The interpretation below is my recommended default and is what gets built
(the experiment instructions say to proceed without waiting for confirmation).

## Interpretation of the whole system

An **AI-assisted advertising-poster maker** for a product photo:

1. The user uploads a photo (r1) and boxes the product (r2); a vision model segments it into a
   transparent cut-out (r3) with its mask (r4).
2. The user fills a campaign brief (r5); an LLM proposes design concepts (r6), shortlists
   them (r7), the user picks one (r8). *(Process 2 revises the concept with feedback.)*
3. The user specifies copy requirements (r9); the LLM writes headline candidates (r10), a
   scoring model scores them (r11), deterministic code keeps the best distinct ones (r12),
   the LLM extracts keywords (r13) and expands them into supporting copy (r14); the user picks
   one headline (r15) and several supporting lines (r16). *(Process 3 loops: the user edits
   lines and the copy request, the LLM polishes them.)*
4. The LLM proposes a poster layout (r17_1); the user drags/resizes boxes (r17_2) and draws a
   rough background sketch (r18); the user specifies a visual style (r19); the LLM composes a
   background-generation prompt (r20).
5. An image model generates background candidates (r21, SVG); code validates/dedupes them
   (r22); the user picks one (r23). *(Process 4 loops: edit layout, sketch, prompt → regenerate.)*
6. A harmonisation model adapts the chosen background to product + layout (r24); the
   compositor renders the poster (r25); the user finishes it by hand (draw / add stickers) and
   exports the final artwork (r26).
7. *(Process 5)* From the cut-out and mask, code extracts the product geometry (r29: contour +
   bounding box); the user selects a crop region on it (r30); code renders the crop (r31) as a
   detail image for download.

## Stack (empty repo → minimal stack)

- Frontend: Vite + React 19 + TypeScript, no UI library, plain CSS.
- Backend: Express 5 in TypeScript run with `tsx`; validation with `zod`.
- Models: every model step goes through **one function** `callModel()` in
  `server/provider.ts`, which runs `claude -p … --output-format json` with `CLAUDECODE`
  removed from the environment. Swap provider by replacing that function.
- Images for vision steps are written to a temp dir and the CLI is allowed the `Read` tool
  only, so Claude can look at them.
- Image *generation* (model_4) and image *translation* (model_5) are realised as SVG
  generation by Claude, since no image API is available.
- Persistence: in-memory React state for the session; earlier rounds kept in memory.

## Representations

| id | type (role medium) | contents | file |
|---|---|---|---|
| r1 sourceImage | artifact visual | uploaded photo (dataURL, w, h) | src/types.ts, src/steps/ProductStep.tsx |
| r2 regionSelection | selection spatial | user-drawn box {x,y,w,h} in image px | ProductStep.tsx |
| r3 productCutout | artifact visual | transparent PNG of product, cropped to mask bbox | ProductStep.tsx, src/lib/canvas.ts |
| r4 productMask | selection spatial | polygon (normalized to source image) | server/steps.ts (model_1) |
| r5 brief | instruction record | productName, description, audience, goal, tone, format | ConceptStep.tsx |
| r6 concepts* | artifact record | {title, keyMessage, visualDirection, mood, palette[]} ×6 | server/steps.ts |
| r7 shortlist* | artifact record | r6 subset with rationale (model_2 select) | server/steps.ts |
| r8 concept | artifact record | chosen concept (r8_2 after revision) | ConceptStep.tsx |
| r27 conceptFeedback | instruction record | {feedback, keep, change} | ConceptStep.tsx (Process 2) |
| r28 revisedConcepts* | artifact record | regenerated (r28_1) and shortlisted (r28_2) concepts | server/steps.ts |
| r9 copyRequest | instruction record | language, tone, maxHeadlineWords, mustInclude, avoid | CopyStep.tsx |
| r10 headlines* | artifact language | 12 headline candidates | server/steps.ts |
| r11 headlineScores* | artifact numeric | 0–1 score per headline (model_3) | server/steps.ts |
| r12 topHeadlines* | artifact language | top 5 distinct by score (tool_1) | server/tools.ts |
| r13 keywords* | artifact language | keywords extracted from r12 | server/steps.ts |
| r14 supportCopy* | artifact language | subheads/body/CTA lines from keywords | server/steps.ts |
| r15 headline | artifact language | chosen headline | CopyStep.tsx |
| r16 copyLines* | artifact language | chosen supporting lines (r16_2 = user edits) | CopyStep.tsx |
| r17 layout | artifact spatial | canvas aspect + boxes {role,x,y,w,h,align} (r17_1 model, r17_2/3 human) | LayoutStep.tsx |
| r18 sketch | artifact visual | user drawing on the layout (PNG) | LayoutStep.tsx |
| r19 styleSpec | instruction record | style, mood, colors, avoid | LayoutStep.tsx |
| r20 bgPrompt | instruction language | composed background prompt, editable | LayoutStep.tsx / BackgroundStep.tsx |
| r21 backgrounds* | artifact visual | generated SVG backgrounds | server/steps.ts (model_4) |
| r22 validBackgrounds* | artifact visual | sanitized, deduped SVGs (tool_1) | server/tools.ts |
| r23 chosenBackground | artifact visual | picked SVG | BackgroundStep.tsx |
| r24 harmonizedBackground | artifact visual | SVG adapted to product/layout (model_5) | server/steps.ts |
| r25 composedPoster | artifact visual | rendered PNG (tool_2) | src/lib/canvas.ts |
| r26 finalPoster | artifact visual | user-finished, exported PNG | FinishStep.tsx |
| r29 productGeometry | artifact spatial | contour + bbox of product (tool_2) | src/lib/canvas.ts |
| r30 cropSelection | selection spatial | user box on the geometry view | CropTool.tsx |
| r31 detailCrop | artifact visual | rendered crop PNG (tool_2) | CropTool.tsx |

## Transformations (process order)

| # | actor op | implementation | file |
|---|---|---|---|
| P1.1 | human select | drag box on photo | ProductStep.tsx |
| P1.2 | model_1 extract | `/api/extract-product` → `extractProduct` (vision, polygon) + `cutoutFromPolygon` | server/steps.ts, src/lib/canvas.ts |
| P1.3 | human specify | brief form | ConceptStep.tsx |
| P1.4 | model_2 generate~ | `generateConcepts` | server/steps.ts |
| P1.5 | model_2 select | `shortlistConcepts` | server/steps.ts |
| P1.6 | human select | concept cards | ConceptStep.tsx |
| P1.7 | human specify | copy request form | CopyStep.tsx |
| P1.8 | model_2 generate~ | `generateHeadlines` | server/steps.ts |
| P1.9 | model_3 translate | `scoreHeadlines` | server/steps.ts |
| P1.10 | tool_1 select | `selectTopTexts` | server/tools.ts |
| P1.11 | model_2 extract | `extractKeywords` | server/steps.ts |
| P1.12 | model_2 expand~ | `expandKeywords` | server/steps.ts |
| P1.13 | human select | pick headline + lines | CopyStep.tsx |
| P1.14 | model_2 generate~ | `generateLayout` | server/steps.ts |
| P1.15 | human modify | drag/resize boxes | LayoutStep.tsx (LayoutEditor) |
| P1.16 | human generate | sketch pad | LayoutStep.tsx (SketchPad) |
| P1.17 | human specify | style form | LayoutStep.tsx |
| P1.18 | model_2 compose~ | `composeBackgroundPrompt` | server/steps.ts |
| P1.19 | model_4 generate~ | `generateBackgrounds` (parallel SVG) | server/steps.ts |
| P1.20 | tool_1 select | `selectValidSvgs` | server/tools.ts |
| P1.21 | human select | background gallery | BackgroundStep.tsx |
| P1.22 | model_5 translate | `harmonizeBackground` | server/steps.ts |
| P1.23 | tool_2 compose | `composePoster` | src/lib/canvas.ts |
| P1.24 | human generate | finishing pad + export | FinishStep.tsx |
| P2.1 | human specify | feedback form | ConceptStep.tsx |
| P2.2 | model_2 generate~ | `generateConcepts` with feedback | server/steps.ts |
| P2.3 | model_2 select | `shortlistConcepts` | server/steps.ts |
| P2.4 | human select | pick → r8_2 | ConceptStep.tsx |
| P3.1 | human modify | edit lines + copy request | CopyStep.tsx (RefinePanel) |
| P3.2 | model_2 modify~ | `polishCopy`, loop back | server/steps.ts |
| P4.1 | human modify | edit layout/sketch/prompt | BackgroundStep.tsx |
| P4.2 | model_4 generate~ | `generateBackgrounds` | server/steps.ts |
| P4.3 | tool_1 select | `selectValidSvgs`, back to gallery (rounds kept) | server/tools.ts |
| P5.1 | tool_2 extract | `extractGeometry` | src/lib/canvas.ts |
| P5.2 | human select | crop box on geometry view | CropTool.tsx |
| P5.3 | tool_2 translate | `renderCrop` | src/lib/canvas.ts |

## Images
None in the design.

## Open choices and defaults taken
- Provider: local Claude Code CLI (`claude -p --output-format json`), one function.
- Model roles: separate system prompts per role; per-role model override via env
  (`MODEL_1`…`MODEL_5`), default = CLI default.
- Image generation: SVG via Claude.
- Persistence: none (in-memory session).
- Layout: left step rail (6 stages) + main workspace; side tools for processes 2, 3, 5.
