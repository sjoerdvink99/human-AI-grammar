# NOTES — decisions the design did not determine

The design gave only eight process expressions. Its `goal`, `description`, process names and descriptions, `representations`, `references`, and `images` were all empty, and every identifier was opaque (`r1` … `r35`, `tool_1` … `tool_5`). So almost everything below is my choice. The expressions themselves were followed step by step, and every transformation can be reached in the running app. I checked this with a Playwright walk through processes 1–8 (no console errors) and with Vitest tests on the tool functions.

## What the system is
- **The overall interpretation.** I read the system as a **constraint-based visualization recommender**. The reasoning: a table is profiled into a record; a human gives two instruction records (one is later used as constraints for `match`, the other is later `modify`'d from selected examples); a program is composed, executed into many formal solutions, translated into another formal language, executed into records, scored as numeric values, filtered, and rendered.
- **What each tool does.** `tool_1` is a spec engine. `tool_2` is a recommender knowledge base (compose / evaluate / select / match / extract / modify). `tool_3` is a constraint solver. `tool_4` is a Vega-Lite translator and executor. `tool_5` is a renderer.
- **No model calls.** The design has no `model` actors and no `~` steps, so the app never calls a model. That means the Claude CLI requirement never comes into play: there is no model step for it to implement, and I didn't add a provider function that nothing would call.

## Representation contents (all invented)
| id | chosen meaning |
| --- | --- |
| r1 | CSV table (upload) or a bundled, seeded synthetic housing dataset (400 rows, 9 columns) |
| r2 | profile options: included columns, per-column type override, row limit |
| r3 | schema: per-field type (quantitative/temporal/ordinal/nominal), cardinality, missing, min/max/mean, top values, plus typed rows |
| r4 | a small summary chart per field (histogram / monthly area / top-10 bars) |
| r5 | chart request: fields of interest, allowed marks, allowed channels, number of extra wildcard fields, top-k, toggles for 14 named hard constraints |
| r6 | weights for 21 named soft constraints; versioned, restorable |
| r7 | query / main chart: mark + encodings, with `?` wildcards; versioned (r7_1 partial query, later versions fully specified) |
| r8, r16 | a small line-based constraint language I designed (`field`, `mark`, `channel`, `slot`, `hard`, `soft`, `anchor`, `maxedits`, `optimize top k`) |
| r9, r17 | answer sets written as Prolog/ASP-style facts (`mark(bar). encoding(e0). field(e0,"x"). … violation(k,n). cost(c).`) |
| r10, r18 | Vega-Lite v5 JSON, with violations and weights in `usermeta` |
| r11, r19 | the spec compiled with `vega-lite` (validation), plus execution stats on the data: number of marks drawn, discrete cardinality per channel, and data-dependent violations (`overplotting`, `too_many_categories`) |
| r12, r20 | cost = static weighted cost + weighted data violations |
| r13, r21 | top-k by cost (k from r5 for recommendations; 8 for related charts) |
| r15 | anchor chart for "related" exploration (charts at most 2 edits away; `anchor_edit` soft constraint) |
| r23 | chart chosen to become the main chart |
| r25, r26 | related chart chosen → a composition of [main view, related view] (hconcat or vconcat) |
| r28, r29 | edit request (add/remove field, move channel, set aggregate, toggle bin, change mark, swap x/y) and scope (main only vs all views; layout) |
| r30, r32, r33 | edit scripts in a small DSL (`target …`, `set mark bar`, `add field "f" channel color`, …) |
| r34 | pairwise preference: one chart marked better, one worse |
| r35 | feature facts of the two charts (`feature(c3,aggregate,1).`) |

## Algorithms
- **Solver (tool_3).** Branch-and-bound enumeration. Marks are assigned first, then slots. Local hard constraints prune at each slot, global hard constraints are checked at the leaves, and the monotone static soft cost is used as the bound. The solver returns the k cheapest answer sets. Symmetry is broken for wildcard extra slots. Typical runs take 30–70 ms.
- **Hard and soft constraint sets and default weights.** These are my own choices from general visualization practice, listed in `src/types.ts` and `DEFAULT_WEIGHTS`. After looking at the results I added `bar_unaggregated`, because raw stacked bars were ranking first.
- **Process 3 runs without r5.** Its state contains no r5, so the anchored program enables every hard constraint and allows all marks and channels.
- **Match (process 7).** Enumerates single-operation adjustments to r7 that satisfy r5's hard constraints. It ranks first the adjustments that touch the fields the edit touched, then by default-weight cost. r6 is not in that state, so the user's weights are not used here. It runs automatically after every edit, because process 7 starts with a tool step.
- **Learning (process 8).** A pairwise perceptron step. If cost(better) + 1 > cost(worse), each weight moves by (worse feature − better feature) and is clamped at 0, producing r6_{n+1}. Changed weights are highlighted. Nothing is re-ranked automatically (the design ends at r6_2); the user presses "Recommend charts" again.
- **Process 6 without a composition.** The design's process 6 starts with r26, but I also allow editing when no composition exists yet. In that case only r7 gets a new version. In the composition, the main view always mirrors r7; scope `all_views` also edits the related view.
- **Versions.** Each new version of r7, r6, and r26 is appended to a history list, so earlier versions can be restored or compared. "Restore" appends a copy rather than deleting anything.

## UI
- **Layout.** Three columns: a left sidebar (data and request), a centre gallery (recommendations, then related charts), and a right column (main chart, edit form, adjustments, composed view). A collapsible pipeline inspector at the bottom has a tab for each formal intermediate. The layout stacks into two columns below 1300px.
- **Styling.** Light theme with a blue accent. Field types are colour-coded. The formal representations use a dark code block with a hand-written regex highlighter. Each section has a small id badge (`r7_3 → r24`) so the state can be traced back to the design.
- **Card actions.** Each card has "Use as main" (process 4), "Related" (process 3), ▲/▼ (process 8), and, on related cards, "Compose with main" (process 5).
- **Startup.** The sample data is profiled automatically when the app starts, so the first screen is already usable. Process 1's specify step can still be redone with "Profile data".
- **Libraries.** Vite 6, React 19, TypeScript 5.8, Zustand, vega / vega-lite / vega-embed, d3-dsv, Vitest. Playwright is a devDependency and is used only for the walk-through. I pinned Vite 6 because the default Vite 8 needs Node ≥ 20.19 and this machine has 20.17.
- **Persistence.** None; all state is in memory.

## Did the design remind me of a published system?
Yes. The structure of process 2 (compose a constraint program → solver execute → translate to Vega-Lite → execute → evaluate costs → select → render) strongly reminded me of **Draco** (Moritz et al., "Formalizing Visualization Design Knowledge as Constraints", 2018/2019) and its successor **Draco 2**. In Draco, visualization knowledge is encoded as hard and soft constraints in Answer Set Programming, solved with Clingo, translated to Vega-Lite, and the soft-constraint weights are learned from pairwise preference data with a RankSVM. Process 3 (recommendations anchored on a selected chart) reminded me of **Dziban** (Lin et al., 2020), which anchors Draco recommendations to a prior chart. The overall recommend → specify → related-views loop resembles **Voyager / CompassQL**. I did not recognize processes 5–7 (composition, edit scripts, match) as any specific system.

**Choices that came from that knowledge rather than from the design:**
- Reading the whole system as a constraint-based visualization recommender at all, and choosing Vega-Lite as the formal target language of `tool_4`.
- Answer sets written as ASP-like facts (`mark(bar). encoding(e0). field(e0,…)`), a program with `hard` / `soft` constraints and weights, cost = weighted sum of soft violations, and solving for the k optimal answers. I wrote my own solver instead of using Clingo.
- Partial queries with `?` wildcards and enumeration over mark / channel / aggregate / bin, as in CompassQL and Draco's partial specifications.
- Learning r6 from a pairwise "better vs worse" selection with a linear pairwise update. This is a simplified analogue of Draco's RankSVM weight learning.
- The anchored "related charts" program with an edit-distance penalty (`anchor_edit`, `maxedits 2`), as in Dziban.
- Several named constraints (continuous field on color, high-cardinality color, shape only for low-cardinality discrete fields, rect needs discrete x/y) echo the kinds of constraints Draco has. Their exact set, names, and weights are mine.
