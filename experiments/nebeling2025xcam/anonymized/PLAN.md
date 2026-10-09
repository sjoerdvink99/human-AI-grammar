# PLAN — System X

The design (`design.json`) has 12 processes, no goal, no descriptions, no
representation descriptions, no references and no images. Every actor is
`human`, `tool_1`, or `tool_2`; **there are no model steps**, so no Claude CLI
call is needed. Everything below that names a domain is an inference made to
give the abstract identifiers concrete meaning (taken as the default, per the
experiment instructions).

## Inferred domain

`r1` (spatial artifact) is shared by every process and is always paired with a
record (`r2`) that is modified and then *translated* into a visual (`r4`). That
reads as: a spatial dataset + a view specification that is rendered. Chosen
concretisation: **a terrain explorer** — a heightfield with named sites, a view
spec (camera, colour map, layers, highlight), rendered to a canvas.

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | artifact spatial | `Terrain`: heightfield grid (w×h elevations, metres) + named sites (x,y) | `src/design/types.ts`, `src/data/terrain.ts` |
| r2 | artifact record | `ViewSpec`: centre x/y, zoom, colormap, layers (hillshade, contours, sites), highlight region, version history | `types.ts`, kept in `App.tsx` state with history |
| r3 | instruction record | `ViewSettingsInstruction`: form values (zoom, colormap, layer toggles, exaggeration) | `components/SettingsPanel.tsx` |
| r4 | artifact visual | main map canvas render | `render/render.ts` `translateView` |
| r5 | selection spatial | brushed rectangle on the map (terrain coords) | `components/MapView.tsx` |
| r6 | instruction spatial | a clicked point ("find the landform here") | `MapView.tsx` |
| r7 | selection spatial | region grown from the point (basin/peak flood fill), as bbox + cell mask | `tools/tool1.ts` `selectRegionAt` |
| r8 | instruction audio | recorded speech | `tools/tool2.ts` |
| r9 | instruction language | transcript (Web Speech API; typed fallback) | `tool2.ts`, `components/VoicePanel.tsx` |
| r10 | selection record | parsed command `{action, target, amount}` | `tool1.ts` `extractCommand` |
| r11 | instruction spatial | pan drag / wheel-zoom gesture (dx, dy, zoom factor, anchor) | `MapView.tsx` |
| r12 | artifact numeric * | per-site sensor readings | `data/terrain.ts` |
| r13 | selection record | `{siteId, value, criterion}` chosen by max/min | `tool1.ts` `selectReading` |
| r14 | artifact record * | view bookmarks `{id, name, centre, zoom, score?}` | `data/terrain.ts`, App state |
| r15 | artifact record * | features of interest `{siteId, weight}` | `data/terrain.ts` |
| r16 | artifact numeric * | per-bookmark coverage score | `tool1.ts` `assignScores` |
| r17 | selection record | best-scoring bookmark | `tool1.ts` `selectBest` |
| r18 | selection record | recommended / queried bookmark | `tool1.ts` |
| r19 | selection record | bookmark the human clicked | `components/BookmarkGallery.tsx` |
| r20 | artifact visual | preview render of a bookmark | `render.ts` `translateBookmark` |
| r21 | instruction record | bookmark query `{text, minScore, mustContainSite}` | `components/BookmarkQuery.tsx` |
| r22 | artifact visual | post-processed image (relief/sharpen filter) | `tool1.ts` `executeFilter` |
| r23 | artifact visual | final export image (legend + scale bar composed) → PNG | `tool1.ts` `executeCompose` |
| r24 | artifact spatial | extracted contour line segments | `tool1.ts` `extractContours` |
| r25 | artifact visual | contour overview render | `render.ts` `translateContours` |
| r26 | artifact visual | uploaded overlay image (aerial photo / scanned map) | `components/OverlayPanel.tsx` |
| r27 | instruction spatial | three control-point pairs (image px ↔ terrain coords) | `OverlayPanel.tsx`, `MapView.tsx` |
| r28 | artifact record | affine registration transform | `tool1.ts` `modifyRegistration` |
| r29 | artifact visual | terrain with registered overlay composited | `render.ts` `translateOverlay` |

## Transformations

| process | step | code |
| --- | --- | --- |
| P1 | human specify r3 | SettingsPanel "Apply" |
| | tool_1 modify r2_1→r2_2 | `applySettings` |
| | tool_1 translate → r4_1 | `translateView` |
| P2 | human select r5 | shift-drag brush on map |
| | tool_1 modify → r2_3 | `zoomToSelection` |
| | translate → r4_2 | `translateView` |
| P3 | human specify r6 | alt/option-click (or "Landform" tool) |
| | tool_1 select r7 | `selectRegionAt` |
| | tool_1 modify → r2_4 | `focusRegion` |
| | translate → r4_3 | `translateView` |
| P4 | human specify r8 | VoicePanel mic button |
| | tool_2 translate r9 | `transcribe` (Web Speech API) |
| | tool_1 extract r10 | `extractCommand` (rule parser) |
| | tool_1 modify → r2_5 | `applyCommand` |
| | translate → r4_4 | `translateView` |
| P5 | human specify r11 | drag to pan, wheel to zoom |
| | tool_1 execute → r2_6 | `executeNavigation` |
| | translate → r4_5 | `translateView` |
| P6 | tool_1 select r13 from r12 | `selectReading` (Readings panel) |
| | tool_1 modify → r2_7 | `focusSite` |
| | translate → r4_6 | `translateView` |
| P7 | tool_1 assign r16 | `assignScores` |
| | tool_1 select r17 | `selectBest` |
| | tool_1 modify r14_1→r14_2 | `refineBookmarks` |
| | tool_1 select r18_1 | `selectBest` |
| | translate → r4_7 | `translateView` of the bookmark |
| P8 | human select r19 | click thumbnail |
| | translate → r20_1 | `translateBookmark` |
| P9 | tool_1 select r18_2 from r21 | `queryBookmarks` |
| | translate → r20_2 | `translateBookmark` |
| P10 | tool_1 execute r22, r23 | `executeFilter`, `executeCompose` (Export) |
| P11 | tool_1 extract r24 | `extractContours` |
| | translate → r25 | `translateContours` |
| P12 | human specify r27 | click control points |
| | tool_1 modify r28 | `modifyRegistration` (affine solve) |
| | translate → r29 | `translateOverlay` |

## Choices (defaults taken)

- Stack: Vite + React + TypeScript, Vitest for tool tests. No backend (no model
  steps exist). Rendering on 2D canvas.
- Provider: none required. `src/model/provider.ts` is **not** created; see NOTES.
- Persistence: in-memory; view-spec history kept for undo.
- Layout: map centre, left column of control panels (one per process), right
  column with bookmark gallery/preview, contour overview, export.
- Images: none supplied.
