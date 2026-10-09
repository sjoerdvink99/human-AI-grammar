# PLAN — System X

The design has no goal, descriptions, representation notes, references or images. Only the six
expressions are given, so the interpretation below is my own and is recorded here (and in NOTES.md).

## Interpretation

`r1` (artifact visual) is a **chart** rendered from `r2` (artifact record), the **chart spec with its
data** (title, x / y / series fields, rows). The human brushes a region of the chart (`r3`, spatial
selection). Deterministic tools classify the brush, pick the rows inside it, decide which kinds of
facts apply, compute them, and turn them into template sentences. A model rewrites the sentences into
one fluent caption, and a final tool composes the caption into **chart annotations** (text records
`r11`, each anchored at a chart position `r10`). A second flow suggests annotations for related parts
of the chart. Annotations can be edited and moved, and arranged into a **story graph** (`r19`).

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 | visual | SVG line chart rendered from r2 | `web/src/components/ChartView.tsx` |
| r2 | record | `ChartSpec {title, xField, yField, seriesField, xType, rows}` | `shared/types.ts`, `web/src/datasets.ts` |
| r3 | spatial selection | `Brush {x0,x1,y0,y1}` in data coordinates (+ pixel rect for drawing) | `shared/types.ts` |
| r4 | categorical label | `SelectionKind = 'point' \| 'span' \| 'box'` | `shared/tools.ts` |
| r5 | tabular selection | rows of r2 inside the brush (`Row[]`), shown as a table | `shared/tools.ts`, `web/src/components/RowsTable.tsx` |
| r6 | categorical selection* | `FactType[]` from {extreme, trend, change, comparison, outlier, value} | `shared/tools.ts` |
| r7 | record* | `Fact {id,type,series,…,anchor}` | `shared/tools.ts` |
| r8 | language* | template sentences, each carrying an anchor tag `⟦f1⟧` | `shared/tools.ts` |
| r9 | language | model caption (tags kept so tool_4 can anchor sentences); editable | `server/model.ts`, `web/src/components/CaptionPanel.tsx` |
| r10 | spatial selection* | `Anchor {x,y,series}` per annotation (draggable) | `shared/types.ts` |
| r11 | record* | `Annotation {id,text,factType,anchorId,insightId}` | `shared/types.ts` |
| r12 | record* | candidate related segments `Segment {series,x0,x1,reason}` | `shared/tools.ts` |
| r13 | record* | `Fact` per segment | `shared/tools.ts` |
| r14 | language* | template sentence per segment | `shared/tools.ts` |
| r15 | language* | model-rewritten short annotation per segment | `server/model.ts` |
| r16 | record* | `Suggestion {id,text,segment,anchor}`; editable (r16_2) | `web/src/components/SuggestionsPanel.tsx` |
| r17 | selection record* | ids of suggestions the user checks | same |
| r18 | selection record* | ids of annotations checked for the story | `web/src/components/AnnotationList.tsx` |
| r19 | graph | `StoryGraph {nodes,edges}` (React Flow) | `web/src/components/StoryGraph.tsx` |
| r20 | selection record | the one annotation being edited | `web/src/App.tsx` |

## Transformations

| process | step | code |
|---|---|---|
| 1 | human select (brush) | `ChartView` brush |
| 1 | tool_1 assign | `assignSelectionKind` |
| 1 | tool_1 select | `selectRows` |
| 1 | tool_2 select | `selectFactTypes` |
| 1 | tool_2 extract | `extractFacts` |
| 1 | tool_3 translate | `translateFacts` |
| 1 | model modify~ | `POST /api/caption` → `modifyCaption` → `callModel` |
| 1 | tool_4 compose | `composeAnnotations` |
| 2 | tool_2 expand | `expandSegments` (button "Suggest related") |
| 2 | tool_2 extract | `extractSegmentFacts` |
| 2 | tool_3 translate | `translateFacts` |
| 2 | model modify~ | `POST /api/suggestions` → `modifySuggestions` → `callModel` |
| 2 | tool_4 compose | `composeSuggestions` |
| 2 | human select / modify | checkboxes + text fields in `SuggestionsPanel` |
| 3 | human modify | caption textarea in `CaptionPanel` |
| 4 | human select / compose | checkboxes in `AnnotationList`, "Add to story" + connecting nodes in `StoryGraph` |
| 5 | human modify | drag, connect, relabel, delete in `StoryGraph` |
| 6 | human select / modify | click an annotation (chart or list) → edit text, drag its anchor |

## Open choices (defaults taken)

- Stack: Vite + React + TypeScript frontend, Express (tsx) backend, one repo.
- Model provider: local `claude -p --output-format json`, CLAUDECODE removed, behind `callModel()` in `server/model.ts`.
- Persistence: in browser memory + localStorage; no database.
- Data: three bundled sample datasets plus CSV upload.
- Layout: chart left/top, side panel with steps, story graph below.
- Process 2 trigger: explicit button after a selection (no description says otherwise).
