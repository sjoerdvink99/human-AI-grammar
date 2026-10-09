# NOTES — decisions the design did not determine

The design gives 12 processes over identifiers `r1`…`r29` with roles and
media. It has no name beyond "System X", and no goal, system or process
descriptions, representation descriptions, references or images. So almost
everything about **what** the system is for was my own call. Below is every
decision I made and what I chose.

## 1. Domain and meaning of identifiers

| Decision | Choice | Reasoning from the design |
| --- | --- | --- |
| What the system is | A **terrain explorer** (map viewer for a heightfield with named sites) | `r1` (spatial) appears everywhere, always next to a record `r2` that is modified and then *translated* to a visual `r4`. That reads as "dataset + view spec → rendered view". |
| r1 | Synthetic 256×192 heightfield (value-noise fBm, −200…2400 m, 30 m cells) plus 10 named sites | spatial artifact shared by all processes |
| r2 | `ViewSpec`: centre, zoom, colour map, hillshade/contours/sites layers, exaggeration, highlight, focused site | record that every view-changing process modifies |
| r3 | Settings form (zoom, colour map, exaggeration, layer toggles) | instruction record from a human |
| r4 | Main map canvas | visual output of every r2 change |
| r5 | Brushed rectangle → zoom to fit it | human `select` on spatial |
| r6 → r7 | Clicked point → flood-filled landform (rise or basin around the point's elevation) | human specifies a spatial instruction, tool *selects* a spatial region from it |
| r8 → r9 → r10 | Speech → transcript → command record `{action, target, …}` | audio → language → selection record |
| r11 | Pan/zoom gesture (drag, mouse wheel) executed as navigation | spatial instruction + `execute` |
| r12, r13 | Per-site sensor readings ("snow depth", cm); tool picks max/min site | numeric collection with no human step, so selection is a tool rule |
| r14, r15, r16, r17, r18 | Saved views (bookmarks), weighted features of interest, per-view coverage scores, best view, refined best view | `assign` numeric scores from two record collections; modify the collection; select |
| r19, r20 | Human picks a saved view; preview render | |
| r21 | Query form: name contains, must show site, minimum zoom | instruction record that a tool selects with |
| r22, r23 | Export pipeline: print filter (contrast stretch + unsharp mask), then composition (title, frame, scale bar, north arrow, legend) → PNG | visual → execute → visual → execute → visual, continuing from r4_1 |
| r24, r25 | Contour lines (marching squares) and an overview render of them | spatial extract → visual |
| r26, r27, r28, r29 | Overlay image (sample "1911 survey sheet" or upload), control-point pairs, least-squares affine registration, terrain with the registered overlay | visual + spatial instruction → record → visual |
| tool_1 vs tool_2 | tool_1 = the app's deterministic geometry/rendering engine; tool_2 = speech recogniser | The design's two tool instances |

## 2. Architecture and libraries

- **Vite + React 19 + TypeScript**, plain CSS, 2D canvas rendering. No UI kit, map library or chart library.
- **No backend.** There are no `model` steps, so the experiment's requirement to route model steps through the Claude Code CLI does not apply: no prompts exist and no `claude -p` call is made. If a model step were added later (for example, natural-language parsing of r9), it would go into a single backend `callModel()` function.
- **Speech (tool_2):** browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`), en-US, interim results shown. The recogniser does the audio capture (r8) itself. I added a typed fallback that produces r9 directly because many browsers lack the API. When it is used, the trace says "typed fallback" and r8 is skipped.
- **Command extraction (r10):** a rule-based regex parser, because the design says `tool_1 extract`. It handles: zoom in/out [n], pan north/south/east/west (and up/down/left/right), go to `<site>`, highest/lowest point, set colour map, show/hide contours, hillshade or sites, and reset.
- **Testing:** Vitest unit tests for every tool_1 operation (22 tests). The UI was checked with a headless Playwright walk-through. That script is not part of the repo.
- **Persistence:** none, everything is in memory. The data is generated with a fixed seed, so every load is identical.

## 3. State, versions, loops

- **r2 versions:** every version is kept in a history array (up to 50 entries). The toolbar shows the version count and which process made the current one. Continuous drag and wheel gestures (P5) are merged into a single version per gesture run. The history cannot be reverted from the UI, because no step in the design reverts. A spoken or typed "reset" restores the initial spec.
- **r14_1 → r14_2:** the bookmark collection is replaced in place. Scores are added to each bookmark, and the best one is recentred on the weighted centroid of the features it covers and renamed "(refined)". Running P7 again refines from the latest version.
- **r18 sharing (P7, P9):** one "selected bookmark" state, tagged with the process that set it (P7, P8 or P9).
- **P7's r4_7:** the main map temporarily shows the recommended bookmark, with a banner. Any map interaction or "Back to working view" returns to r2. I did this so P7 does not change r2, because r2 is not in P7's states.
- **P8/P9's r20:** shown as a preview canvas under the gallery. I deliberately did **not** add an "open this view in the map" button, because the design has no step from r14/r19 to r2.
- **P9 trigger:** the query runs live on every edit of the form. If nothing matches, a "No saved view matches" message appears.
- **P6 trigger:** two buttons, "Focus highest reading" and "Focus lowest". The design has no human step, so the button is only the trigger, and the selection rule (max/min) is the tool's.
- **P10 trigger:** an "Export current view" button. It exports whatever the main canvas currently shows (r4) and displays r22 and r23 as thumbnails, plus a download link.
- **P11 trigger:** runs on load and whenever the contour interval changes (50–500 m, default 100 m). The overview also draws the main view's extent as a red rectangle, a small addition that uses the shared r1 context. The main map's own contour layer uses the same `extractContours` at a fixed 200 m.
- **P12:** clicks alternate between image and terrain. Registration is computed from 3 or more pairs (least squares, with the mean residual shown). Also available: undo point, clear, opacity slider (stored in r28), and upload of your own image.

## 4. Layout and styling

- Three columns. Left: View settings (P1), Voice command (P4), Site readings (P6). Centre: the map, with a tool switcher Navigate (P5) / Brush zoom (P2) / Landform (P3). Right: Saved views + Find a view (P8, P9), Recommend view (P7), Contour overview (P11), Export (P10).
- A header tab switches the centre between **Map** and **Overlay registration** (P12), because P12 needs two large canvases side by side.
- Shortcuts: shift-drag = brush, alt-click = landform, whatever mode is active.
- The header shows the last process run in design notation (e.g. `P3 human specify → r6 … tool_1 select → r7 …`), and panels show small `rNN` tags next to intermediate values, so the code can be traced back to the design.
- Visual style: warm off-white background, white cards, green accent (#2f6f4f), orange (#ff8a00) for selections and highlights. Colour maps: terrain (default), viridis, grayscale, bathymetry. Hillshade lit from the north-west at 45°.
- Numeric collections (r12, r16) are drawn as horizontal bar lists, not raw numbers.

## 5. Heuristics inside tool steps

- **Landform (r7):** the point counts as a "rise" if its elevation is at least the mean of its 13×13 neighbourhood, otherwise a "basin". The region is the 4-connected set of cells at or above (rise) or at or below (basin) the clicked elevation. The label shows the area in km².
- **Bookmark score (r16):** Σ over covered features of weight × (1 − 0.5 × distance from centre ÷ half-diagonal), multiplied by zoom^1.2 so that more detailed views of the same features rank higher.
- **Bookmark query (r18_2):** filter by all criteria, then pick the most zoomed-in match.
- **Highest/lowest point:** a global argmax/argmin over the heightfield.

## 6. Did the design remind me of a specific published system?

Not of one specific system I could name with confidence. The voice → transcript → command → view update chain (P4), combined with direct spatial selection on a map (P2, P3, P5), made me think generally of **multimodal map interfaces**: Bolt's "Put-That-There" (1980) and Cohen et al.'s QuickSet (1997). The bookmark scoring and selection (P7) loosely resembled automatic viewpoint selection in visualization research. None of these is a close structural match to all 12 processes, and I did not use any of them as a template.

Choices that came from that general background rather than from the design:
- reading the audio process as **spoken map commands** (zoom/pan/go to place), with a small fixed command vocabulary;
- reading P7 as **"recommend a good viewpoint"**, scored by how well it covers features of interest;
- the export step (P10) as a cartographic layout (scale bar, north arrow, legend), from map-making convention;
- the terrain/GIS domain itself, including contour extraction (P11) and image-to-map georegistration with control points (P12), which come from general GIS practice, not from any specific paper.

Everything else (identifier meanings, layout, heuristics, data) was invented to fit the roles and media in the expressions.
