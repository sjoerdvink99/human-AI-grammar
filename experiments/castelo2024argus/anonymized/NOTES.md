# NOTES — decisions the design did not determine

The design has six expressions and nothing else. Its name ("System X"), goal, description, process names,
process descriptions, representation descriptions, references and images are all empty. Everything below
was my choice.

## Domain and meaning of the representations

- **Domain:** question-driven discovery and exploration of open environmental and city data. I inferred this from
  the structure: language + multimodal input → labels → search-like `execute` steps that end in a record
  collection → facet filter → pick one record → temporal (numeric brush and threshold), grouped
  (categorical → collection of visuals) and spatial (layers → map → region → match) exploration.
- **r1** is a free-text question. **r2** is pasted text plus an optional image (PNG/JPEG/GIF/WebP, max 8 MB). At least one of the two is required.
- **r3*** concepts are `{term, kind ∈ place|time|measure|subject, evidence}`, with 1–12 per question.
- **r4*** gives each concept one catalog vocabulary entry (`variable:*`, `place:*`, `year:*`, `tag:*` or `none`). The
  server enforces this with zod: a value outside the vocabulary or a term that is not one of the concepts fails validation and triggers one retry.
- **r5** is one topic from a fixed list of 7 (`air quality`, `climate & weather`, `water`, `mobility`, `energy`, `noise`,
  `other`), with a confidence and a rationale. The list is enforced by a zod enum.
- **r6** is a node-link "concept map": topic → concepts → catalog labels, alongside a table of the same labels.
- **r7** is the catalog collection (All/Environment/Mobility/Energy/Water). **r8** is a query record
  `{collection, topic, variables, places, years, keywords}` built deterministically from r4/r3/r5/r2. **r9** is the ranking
  (relevance/recency/coverage). **r10*** are dataset metadata records with a score and "why" reasons.
- **r11** is a single facet `{facet, value}`; clicking it again clears it. The facets are collection, variable, district, publisher and tag.
- **r13** is the dataset's metadata plus its daily rows.
- **r14** is the weekly-mean overview line chart. **r15** is a histogram. **r16** is a brushed time range. **r17** is a per-station detail chart. **r18** holds
  the statistics (period, stations, n, mean, min/max, p90). **r19** is a numeric threshold. **r20** counts the station-days above the
  threshold. **r21** is a bar chart of those counts by station.
- **r22** is the group-by choice (station, site type, district, month, weekday). **r23*** are small multiples on a shared scale. **r24** is
  one overlay chart of all groups. Month and weekday groups are summarised as yearly means, because weekly means of a sparse
  cyclic group are meaningless.
- **r25** is the district polygons. **r26*** are station points coloured by mean. **r27*** are rivers and roads. **r28** is the data extent (dashed box).
  **r29** is the SVG map. **r30** is a rectangle drawn by dragging. **r31** is a table of the matched stations plus the region mean against the dataset mean.
- **r17_2:** the region match redraws the *same* detail chart as P4, limited to the matched stations and labelled "r17 v2".
  Clearing the region returns it to v1. I did not keep v1 alongside v2, because no step compares them.

## Process wiring and triggers (the design gives no descriptions)

- P1 runs when the user clicks **Interpret**. The three model calls run one after another as separate endpoints, so each
  step's status (and r3, then r4) appears as soon as it is ready. **Re-interpret** reruns P1.
- P2: clicking a collection runs `buildQuery` at once. Clicking a ranking runs the search. Changing the collection
  after a ranking is chosen reruns the search.
- P3 filters on the client. Opening a dataset clears the brush and the region.
- P4, P5 and P6 are three tabs ("Over time", "Compare groups", "Map"). The Map tab also shows the time explorer below the map, so the
  r17 → r17_2 update can be seen. P4 and P6 share the brush (r16) and the region.
- The threshold applies to the current detail selection (brush range and region), not to the whole dataset.
- In P4 the expression drops r18 from the state after r19. I keep the statistics visible anyway, because it costs nothing.
- In P1 the last state no longer contains r1. That has no effect on the UI, because later steps only use r2–r5. r1's text reaches r8 only
  through the labels.

## Models and prompts

- Provider: Claude Code CLI behind `server/llm.ts#callModel`. It runs `claude -p <prompt> --output-format json
  --append-system-prompt <role>` with `CLAUDECODE` removed, in a temp working directory. All tools are disallowed, except `Read`
  (scoped with `--add-dir`) when an image is attached; the image is passed by file path for the model to read. The `result` field is
  parsed as JSON, accepting fenced JSON too, and validated with zod. There is one retry, which includes the validation error. The timeout is 180 s.
- I used the default CLI model and no temperature settings.
- The three roles have separate system prompts:
  - model_1 is an "information extraction component… never answer the question".
  - model_2 is a "labelling component… only use vocabulary entries that exist"; the full vocabulary is in the prompt.
  - model_3 is a "classifier… exactly one topic from a fixed list".
- Each prompt includes only the representations in the state before its step. model_3 gets r1, r2, r3 and r4.
- None of the steps is marked `~`, so I did not add regeneration or review-before-commit controls. There are loading, error and
  re-interpret states.

## Data

- The catalog is synthetic and seeded (Mulberry32 PRNG) so that it runs offline. It has 12 datasets, 6–10 stations each, and daily values from 2020–2023 through 2025, with seasonal, weekly, trend, AR(1) noise and spike components. The region ("Merrow Valley") is fictional and laid out on a 60 × 40 km grid with 6 districts, 2 rivers and 3 roads.
- Search scoring is my own heuristic, with these weights: variable +5, topic +3, place +2 each, year +1.5 each, a −2 penalty when the
  query years do not overlap the dataset, and keyword +1 each (word-boundary match, with a stop-word list). Results with a score ≤ 0 are dropped when the collection is "All".
- Nothing is persisted. Sessions live in server memory, and uploads go to the OS temp directory.

## Stack, layout, styling

- The stack is Vite + React 19 + TypeScript on the client and Express 5 + tsx + multer + zod on the server. Charts use d3-scale, d3-shape and d3-array with
  hand-written SVG. There is no map tile server or chart library. Tests use Vitest; the UI walkthrough uses Playwright.
- The layout is a single page of numbered cards (1 Ask → 2 Interpretation → 3 Find data → 4 Explore), with tabs inside Explore.
  The results show a facet sidebar next to a card list. The time explorer puts the overview and histogram side by side, with the detail chart, a statistics card and the threshold card below them.
- Styling is a neutral light theme with a blue accent (#2f6fdf), red for exceedances and thresholds, and a 12-colour categorical palette.
  The map colours stations on a blue→red scale by mean.
- Interactions:
  - Brushing is a mouse drag; a drag shorter than 2 days clears it.
  - The region is a drag rectangle; a tiny drag clears it.
  - The threshold has a slider and a number field.
  - The example question and article are under "Load example".

## Did the design remind me of a published system?

Not of one specific system I can name with confidence. The pattern in P1 (language plus multimodal input → extract → two
assign steps → compose) resembles LLM-assisted dataset search or "data discovery from a question" tools. P4–P6 (overview+detail
brushing, small multiples, map region selection that filters linked charts) is the generic coordinated-multiple-views pattern
from visual analytics, not any single paper. The following choices came from that general background knowledge rather than from the design:

- **The whole domain**, open-data search plus environmental time series with station maps, is my guess. The design does not
  name a domain.
- I read P4's `select numeric → select` as an **overview+detail brush**, and the second numeric instruction as a **threshold**.
- I read P5's `compose → visual*` and `translate → visual` as **small multiples, then a combined overlay**.
- I read P6's four spatial layers as **base map, point markers, line features and extent**, and `match` as point-in-rectangle
  brushing-and-linking into the detail chart.
- I read P3's `selection record` as a **facet filter**, the familiar faceted-search UI.
