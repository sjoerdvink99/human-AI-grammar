# NOTES — decisions the design did not determine

The design gives two expressions and nothing else: no goal, no system or
process descriptions, no representation descriptions, no references, no
images. Identifiers are opaque (`r1`…`r9`). Almost every concrete choice
below is therefore mine.

## Domain and meaning of each representation

| Id | Design says | I chose |
| --- | --- | --- |
| r1 | artifact spatial, 3 versions | A 2D floor/room layout: room size + axis-aligned rectangular objects (kind, x, y, w, h). r1_1 raw input, r1_2 normalised, r1_3 model-edited. |
| r2 | artifact record* | A library of 7 zone-type records (Living, Dining, Kitchen, Sleeping, Work, Bath, Entry/Storage), each with typical object kinds, an area range and a colour. Read-only, shown in a collapsible panel. |
| r3 | instruction numeric | The grouping distance (metres) that steers decomposition. |
| r4 | artifact spatial* | Zones = groups of objects within the grouping distance, with bounding box and area. |
| r5 | artifact record* | Per zone, the ranked similarity scores to every zone type. |
| r6 / r9 | label categorical* | One label per zone from the fixed set {zone types} ∪ {unassigned}. |
| r7 | instruction language | A free-text edit request. |
| r8 | artifact visual | An SVG image of r1_3 (gridded, titled with the instruction). |

## Tool semantics

- **tool_1 modify (normalise)**: unit conversion (m/cm/mm/ft/in → m), synonym → canonical kind mapping (`couch` → `sofa`…), snapping to a 5 cm grid, clamping inside the room, dropping invalid objects, de-duplicating ids.
- **tool_2 extract**: threshold = 1.5 × 75th percentile of nearest-neighbour edge gaps + 0.2 m, clamped to [0.2, 3] m.
- **tool_2 decompose**: single-linkage clustering on rectangle edge-to-edge distance ≤ threshold (union-find). Zones are ordered top-to-bottom, left-to-right and named z1, z2, ….
- **tool_2 match**: score = 0.6 × fraction of zone objects whose kind belongs to the type + 0.25 × breadth (distinct matching kinds, capped at 2) + 0.15 × area fit (1 inside range, exponential falloff outside).
- **tool_2 assign**: best type if its score ≥ 0.4, else `unassigned`.
- **tool_3 translate**: deterministic server-side SVG rendering.
- tool_1, tool_2 and tool_3 are separate code paths. tool_2's four operations share one module.

## Model step (model modify~)

- Provider: local Claude Code CLI, `claude -p --output-format json --tools "" --json-schema <schema> --system-prompt <…>`, prompt on stdin, `CLAUDECODE` removed from the environment, 240 s timeout. It sits behind `callModel()` in `src/model.js`. It reads `structured_output` first and falls back to loosely parsing `result`. There is also a `mock` provider for tests.
- Prompt: the system prompt describes the coordinate system and rules (keep unchanged objects and ids, stay in bounds, avoid overlap, realistic sizes, allowed kinds, respect zone labels). The user prompt contains only the preceding state: r1_2 (JSON in `<layout>`), r4 with r6 labels (one line per zone), and r7 (`<instruction>`). r3 is not included because the design drops it from that state.
- Output schema: `{objects:[{id,kind,x,y,w,h}]}`.
- Validation is enforced in code: unknown kinds and non-numeric geometry are dropped with a warning, objects are clamped inside the room (with a warning), an empty result is rejected, and overlaps are reported as warnings (rugs excepted). There is one automatic retry if a call or validation fails.
- `~` handling: a busy spinner and status text, a **Regenerate** button, and a before/after comparison with changed objects (amber), added objects (green) and removed objects (red dashed). r1_2 is kept for comparison, as the design's final state requires.

## Interaction and flow

- Process 1 starts from **Analyze layout**. The five tool steps then run automatically one after another, and a stepper in the header ticks off each step.
- The r1_1 input can be a sample (studio in cm with synonyms; two-room flat in m), an imported JSON file, or direct editing on the canvas (drag to move, add an object of a chosen kind, delete). Changing r1_1 invalidates the analysis.
- **human modify (labels)**: a label menu on each zone card in the right panel. Clicking a zone on the canvas highlights its card. Corrected labels are marked "corrected", and a "Reset to automatic labels" button returns to r6_1, which is kept.
- **human specify**: a textarea with an "Apply edit with model" button. The button is disabled until zones exist and the text is non-empty.
- **Process 2**: once zones exist, a slider becomes active, prefilled with r3_1. **Re-segment zones** (enabled only when the value changed) runs decompose → match → assign again. If the user had corrected labels, a confirm dialog warns that they will be replaced.
- **Deviation / open point**: the design ends process 2 with r9 and does not say how it rejoins process 1. In the app, r9 becomes the current label set, so the user can still correct it and use it for the model edit. Strictly, that is a human modify on r9 that the design does not contain.
- After the model edit the zones panel stays visible, even though the design's state after `model modify` no longer contains r4/r6. The panel is not used again.

## Layout and styling

- Three columns: controls on the left (input, threshold, instruction, zone types, status), the SVG canvas in the centre, and zones with match-score bars and label menus on the right. A result strip below shows Before r1_2, After r1_3 and Rendered image r8_1, with download buttons for the SVG and the JSON.
- Dark header with a process stepper; process 2 steps have a dashed outline. Each zone type has a fixed colour, used for the zone overlays, card borders, legend and score bars. Unassigned zones are drawn grey and dashed.
- Design identifiers (`r1_2`, `r4_1`, …) appear as small code tags in the UI so each step can be traced.

## Stack and data

- Node 20, a zero-dependency `node:http` server, vanilla ES-module front end with SVG, and `node:test`. There is no build step and no TypeScript (types are given as JSDoc).
- No persistence; state lives in the browser and layouts can be imported and exported as JSON.
- One REST endpoint per transformation.

## Did the design remind me of a published system?

Not of one specific system. With opaque identifiers and no goal, the shape (spatial artifact + record library → extract a parameter → decompose into spatial parts → match against records → assign categorical labels → human correction → natural-language model edit → render to image, plus a "change the parameter and re-segment" branch) is generic. It resembles segmentation-and-labelling pipelines in general, such as object/region detection followed by classification against a catalogue, and LLM-based floor-plan or layout editing tools from recent HCI and graphics work. I did not recognise a particular paper.

Choices that came from general background knowledge rather than from the design:
- reading r1 as a floor plan of furniture and r2 as a room/zone-type catalogue, which is a common setting for LLM layout-editing demos;
- reading r3 as a clustering distance, the usual role of a single numeric parameter that controls a decomposition and that a user retunes (DBSCAN/single-linkage style);
- rendering the result as an SVG floor plan;
- validating LLM spatial output against room bounds and overlaps.

None of these were taken from a specific published system's interface.
