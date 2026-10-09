# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no
references and no images. Only the two expressions are given. Everything below
that names a domain is therefore an interpretation (recorded again in NOTES.md).

## Interpretation (recommended default, taken without waiting)

**Domain: zoning and editing a 2D room / floor layout.**

- `r1` (artifact spatial) — a floor layout: room size plus placed objects
  (furniture/fixtures) with kind, position and size. `r1_1` is the raw layout as
  loaded/drawn, `r1_2` the normalised one, `r1_3` the model-edited one.
- `r2` (artifact record)* — a library of zone-type records (Living, Dining,
  Kitchen, Sleeping, Work, Bath, Storage/Entry), each with typical object kinds
  and an area range.
- `r3` (instruction numeric) — the grouping distance (metres) that instructs the
  decomposition. Extracted automatically, then adjustable by the human (process 2).
- `r4` (artifact spatial)* — zones: groups of nearby objects with a bounding region.
- `r5` (artifact record)* — per-zone match records: ranked template scores.
- `r6` / `r9` (label categorical)* — one zone-type label per zone.
- `r7` (instruction language) — the user's edit instruction.
- `r8` (artifact visual) — a rendered image (SVG) of the edited layout.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| layout (r1_1/r1_2/r1_3) | `Layout {width,height,unit,objects[]}` | room + objects | `src/tools.js`, `public/app.js` state.layout* |
| zoneTypes (r2) | `ZoneType[] {id,name,kinds[],area[min,max],color}` | template library | `src/zoneTypes.js` |
| threshold (r3) | number (m) | grouping distance | state.threshold |
| zones (r4) | `Zone[] {id,objectIds,bbox,area}` | spatial groups | state.zones |
| matches (r5) | `Match[] {zoneId,ranked[{typeId,score}]}` | similarity records | state.matches |
| labels (r6, r9) | `{zoneId: typeId}` from fixed set | zone labels | state.labels |
| instruction (r7) | string | edit request | textarea |
| rendering (r8) | SVG string | image of r1_3 | state.rendering |

## Transformations

| # | actor op | function | file |
| --- | --- | --- | --- |
| P1.1 | tool_1 modify | `normalizeLayout` (`POST /api/normalize`) | src/tools.js |
| P1.2 | tool_2 extract | `extractThreshold` (`POST /api/extract`) | src/tools.js |
| P1.3 / P2.2 | tool_2 decompose | `decomposeZones` (`POST /api/decompose`) | src/tools.js |
| P1.4 / P2.3 | tool_2 match | `matchZones` (`POST /api/match`) | src/tools.js |
| P1.5 / P2.4 | tool_2 assign | `assignLabels` (`POST /api/assign`) | src/tools.js |
| P1.6 | human modify | zone label menus + click-zone-on-canvas | public/app.js |
| P1.7 | human specify | instruction textarea | public/app.js |
| P1.8 | model modify ~ | `modifyLayout` → `callModel` (`POST /api/modify`) | src/modelOps.js, src/model.js |
| P1.9 | tool_3 translate | `renderLayoutSvg` (`POST /api/render`) | src/tools.js |
| P2.1 | human modify | threshold slider + "Re-segment" | public/app.js |

Tool_1..tool_2 steps run automatically in sequence when the user presses
"Analyze layout". Process 2 is triggered when the user changes the threshold
and presses "Re-segment".

## Open choices and defaults

- Stack: Node 20, zero-dependency `node:http` server, vanilla JS + SVG front end, `node:test` tests.
- Model provider: Claude Code CLI (`claude -p --output-format json`, CLAUDECODE removed) behind `callModel()` in `src/model.js`.
- Persistence: none (in-memory in browser); JSON import/export of layouts.
- Layout: three columns — pipeline steps/controls left, canvas centre, zones/labels right; before/after comparison and rendered image below.
