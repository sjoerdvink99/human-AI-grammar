# PLAN — System X

The design has no goal, descriptions, representation descriptions, references or images. Only the
six expressions are given, so the domain is inferred from their structure:

* P1: a text instruction plus a multimodal artifact is interpreted by three model roles into
  extracted labels, assigned labels and one overall label, then composed into a visual.
* P2: the human picks two categorical options, each followed by tool execution, ending in a
  collection of records → a **search** (query record → ranked result records).
* P3: facet-filter the results, then pick one record → **pick a dataset**.
* P4: the dataset becomes two visuals; a numeric selection (brush) and a numeric instruction
  (threshold) drive tool selections → **temporal exploration**.
* P5: a categorical instruction turns the dataset into a collection of visuals then one visual →
  **small multiples by group, combined into one comparison chart**.
* P6: the dataset is composed into spatial layers, rendered, region-selected, and matched; the result
  updates `r17` (→ `r17_2`) → **map with region selection that filters the detail chart**.

**Inferred goal (recommended default, taken without waiting):** *question-driven open-data discovery
and exploration*. A user asks a question and attaches material (text and/or an image such as a news
clipping or a photographed chart). Models interpret it into concepts tied to a data catalog; the user
searches the catalog, picks a dataset and explores it in time, by group and in space.

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 question | instruction language | the user's question | `src/components/AskPanel.tsx`, `shared/types.ts` |
| r2 material | artifact multimodal | pasted text + optional image upload | `AskPanel.tsx`, `server/index.ts` |
| r3 concepts | label record* | `{term, kind: place\|time\|measure\|subject, evidence}` | `server/pipeline.ts` |
| r4 attributeLabels | label record* | `{term, attribute}` where attribute ∈ catalog vocabulary (validated) | `server/pipeline.ts` |
| r5 topic | label record | `{topic ∈ fixed topic set, confidence, rationale}` (validated) | `server/pipeline.ts` |
| r6 conceptMap | artifact visual | SVG node-link map: topic → concepts → attributes | `src/components/ConceptMap.tsx` |
| r7 collection | instruction categorical | catalog collection: All/Environment/Mobility/Energy/Water | `SearchPanel.tsx` |
| r8 query | artifact record | `{collection, topic, variables, places, years, keywords}` | `server/search.ts` |
| r9 ranking | instruction categorical | relevance / recency / coverage | `SearchPanel.tsx` |
| r10 results | artifact record* | dataset metadata + score + match reasons | `server/search.ts` |
| r11 facet | selection record | `{facet, value}` | `ResultsPanel.tsx` |
| r12 filtered | artifact record* | results that match the facet | `src/lib/tools.ts` |
| r13 dataset | artifact record | selected dataset metadata + rows | `App.tsx` |
| r14 overviewChart | artifact visual | daily mean time series | `TimeExplorer.tsx` |
| r15 distribution | artifact visual | histogram of values | `TimeExplorer.tsx` |
| r16 timeRange | selection numeric | brushed `[t0, t1]` | `TimeExplorer.tsx` |
| r17 detailChart | artifact visual | per-station series in range (v2: restricted to map region) | `TimeExplorer.tsx` |
| r18 rangeStats | artifact record | n, mean, min, max, p90 within range | `src/lib/tools.ts` |
| r19 threshold | instruction numeric | slider value | `TimeExplorer.tsx` |
| r20 exceedances | artifact record | rows above threshold, counts by station | `src/lib/tools.ts` |
| r21 exceedanceChart | artifact visual | bar chart of exceedance counts | `TimeExplorer.tsx` |
| r22 groupBy | instruction categorical | station / site type / district / month / weekday | `CompareGroups.tsx` |
| r23 smallMultiples | artifact visual* | one mini chart per group | `CompareGroups.tsx` |
| r24 comparisonChart | artifact visual | all groups overlaid in one chart | `CompareGroups.tsx` |
| r25 baseLayer | artifact spatial | region outline + districts | `src/lib/spatial.ts` |
| r26 stationLayer | artifact spatial* | station points | `spatial.ts` |
| r27 featureLayer | artifact spatial* | rivers and roads | `spatial.ts` |
| r28 extent | artifact spatial | bounding box of the stations | `spatial.ts` |
| r29 map | artifact visual | SVG map | `MapView.tsx` |
| r30 region | selection spatial | dragged rectangle | `MapView.tsx` |
| r31 regionSummary | artifact record | matched stations + their stats | `spatial.ts` |

## Transformations

| process | step | function / component | file |
|---|---|---|---|
| P1 | model_1 extract | `extractConcepts` | `server/pipeline.ts` |
| P1 | model_2 assign | `assignAttributes` | `server/pipeline.ts` |
| P1 | model_3 assign | `assignTopic` (gets r2,r3,r4 — and r1, which is in its input state) | `server/pipeline.ts` |
| P1 | tool compose | `composeConceptMap` | `src/lib/tools.ts` + `ConceptMap.tsx` |
| P2 | human specify | collection buttons | `SearchPanel.tsx` |
| P2 | tool execute | `buildQuery` (POST /api/query) | `server/search.ts` |
| P2 | human specify | ranking buttons | `SearchPanel.tsx` |
| P2 | tool execute | `runSearch` (POST /api/search) | `server/search.ts` |
| P3 | human select | facet chips | `ResultsPanel.tsx` |
| P3 | tool select | `filterByFacet` | `src/lib/tools.ts` |
| P3 | human select | "Open" on a result card | `ResultsPanel.tsx` |
| P4 | tool translate | `toDailySeries`, `toHistogram` | `src/lib/tools.ts` |
| P4 | human select | brush on r14 | `TimeExplorer.tsx` |
| P4 | tool select | `selectRange` | `src/lib/tools.ts` |
| P4 | human specify | threshold slider | `TimeExplorer.tsx` |
| P4 | tool select | `selectExceedances` | `src/lib/tools.ts` |
| P4 | tool translate | bar chart of r20 | `TimeExplorer.tsx` |
| P5 | human specify | group-by buttons | `CompareGroups.tsx` |
| P5 | tool compose | `composeSmallMultiples` | `src/lib/tools.ts` |
| P5 | tool translate | `composeComparison` (overlay) | `CompareGroups.tsx` |
| P6 | tool compose | `composeLayers` | `src/lib/spatial.ts` |
| P6 | tool translate | SVG map rendering | `MapView.tsx` |
| P6 | human select | rectangle drag | `MapView.tsx` |
| P6 | tool match | `matchRegion` → sets r17 v2 + r31 | `src/lib/spatial.ts` |

## Open choices (defaults taken)

* Stack: Vite + React + TypeScript client, Express (run with `tsx`) server, one package.
* Model provider: Claude Code CLI (`claude -p --output-format json`, CLAUDECODE removed), wrapped in
  `server/llm.ts#callModel`; output validated with zod.
* Data: a synthetic, seeded catalog of 12 datasets in the fictional "Merrow Valley" region (no network).
* Charts and map: hand-written SVG with d3-scale/d3-shape; no tile server.
* Persistence: none (in-memory per session); uploaded images stored in OS temp dir.
* Layout: one page, numbered sections top to bottom (Ask → Interpretation → Find data → Explore).
