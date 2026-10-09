# NOTES: decisions the design did not determine

The design gives five processes, the representation descriptions, and the actor roles: an LLM, `tool_1` for the VA interface and data handlers, `tool_2` for rule-based insight functions, and `tool_3` for the tour guide. It has no references and no images. Everything below is my choice.

## Overall application

- **Which "existing VA system" to augment.** The design assumes one exists, but the directory was empty, so I built one: the *Hotel Review Explorer*. It has a scatterplot (price × rating, colored by category), a bar chart (reviews per city, shaded by mean rating), a timeline (monthly counts plus a mean-rating line), and a table of review texts. I chose a review dataset because process 3 needs "selected textual data".
- **Dataset.** 240 synthetic reviews generated deterministically (`server/dataset.ts`), with fields id, hotel, city, category, date, price, rating, and text. I planted patterns so the analysis has something to find: noise complaints in Lisbon, overpriced Paris luxury hotels, good-value Berlin budget hotels, a declining trend in Amsterdam, and price outliers. Texts are assembled from sentence templates.
- **system_spec format.** A JSON record (`server/systemSpec.ts`) with the dataset's fields, then each view's chart type, encodings (channel → field → description), and interactions, plus the links between views. The developer writes it by hand ("developer-side configuration").
- **Processes 2 and 3 as one application.** Both start from the same state and are triggered by the same human selection, so I made them two modes of the assistant panel ("Recommend insights" and "Suggest questions"). Every new selection runs the active mode.
- **Ending an analysis round.** An *End round* button in the interaction stream closes the round. The next saved step opens a new one. Rounds are what process 5's `selected_path` selects.
- **The return to `views_1` at the end of processes 2 and 3.** After annotating and saving, the views stay as they are, with the annotations and the selection still shown. The next selection clears the annotations and starts the next loop iteration. I read the loop as "ready for the next selection", not "wipe the views".
- **Superseded runs.** If the analyst makes a new selection while a model pipeline is running, the old run is discarded and its pending questions are marked inactive. A run counter in `App.tsx` handles this.
- **Persistence.** History, including screenshots, is a JSON file on the server. The analysis task is stored in localStorage. The tour is cached in server memory and can be regenerated.

## Stack and libraries

- Vite, React 19, TypeScript, and d3 v7 for the views. Express 5 run with `tsx`. zod validates model outputs. vitest runs the tests. There is no CSS framework; the stylesheet is hand-written.
- The tour guide (`tool_3`) is hand-written: a spotlight cut-out plus a popover with Back, Next, Skip, and arrow-key support. I used no tour library.
- **LaTeX rendering.** No TeX engine is installed, so `tool_1 execute` for the report is a deterministic renderer (`server/latex.ts`). It turns the Beamer subset that the prompt allows into HTML slides: frames, frametitle, titlepage, itemize, enumerate, \textbf, \emph, \includegraphics, and common symbols. The `.tex` source can be downloaded and compiled elsewhere.
- **Screenshots.** At save time, the scatterplot and every SVG view that carries an annotation are serialized as SVG data URLs. The table view is never captured. Annotation texts are drawn inside the SVG so they appear in screenshots and on report slides.

## Model calls

- **Provider.** `callModel()` in `server/llm.ts` is the one swappable function. It runs `claude -p --output-format json --no-session-persistence --tools "" --system-prompt … --json-schema …` with `CLAUDECODE` removed. The prompt goes in over stdin and the result is read from `structured_output`. Every output is checked against a zod schema, with one retry on invalid output or error. No model is pinned; `CLAUDE_MODEL` can set one.
- **Shared system prompt.** "Language-model component of a VA assistant; answer only with JSON; be concrete, cite numbers, never invent data; never mention internal ids."
- **One prompt per operation** (`server/pipelines.ts`), each built from the representations in the preceding state:
  - P1 generate: the full system_spec → 6–9 steps, each {target ∈ views ∪ {chat, stream}, title, body}.
  - P2 select: task, view encodings, selection context (without texts), the function catalog, and the last 6 history steps → 3–5 `{name, field, direction, k}`.
  - P2 evaluate: task, views, selection context, computed insights, and history → for each insight {id, score 0–1, explanation, view}. Results are sorted by score. Only the top 3 with score ≥ 0.3 are annotated and saved; all of them are shown in the chat.
  - P3 select: insight types from a fixed set I defined (sentiment, recurring_topics, complaints, praise, comparison_with_rest, price_value_perception) → 1–4 types.
  - P3 generate questions: types, task, and selection context, which includes 12 sample texts → 3–4 questions.
  - P3 generate text insights: the chosen question plus the selected rows as CSV (at most 120) → 2–4 {finding, evidence ids, view}.
  - P4 answer: the question, the view encodings, a view-state sentence, and all 240 rows as CSV with a `selected` column → {answer, sources ≤ 40, view}.
  - P5 draft: the round's steps and the screenshot names and captions → Markdown with `[figure: NAME]` markers.
  - P5 translate: the draft and the screenshot names → a complete Beamer document using only the allowed macros.
- **Constraints enforced in code, not only in the prompt:**
  - Function names, view ids, and insight types are JSON-schema enums, checked again with zod.
  - Evidence and source ids are filtered to rows that exist in the selection or the dataset.
  - Scores are clamped to the range 0–1.
  - Function arguments are sanitized to valid fields.
  - LaTeX output must contain a frame.
  - Missing figures show up as visible placeholders.
- **Splitting P2 and P3 into separate HTTP calls.** Each model or tool operation is its own endpoint, so the chat can show a progress list per operation, named after the design's steps (for example "model select → analytical functions"). Errors show a Retry button.

## tool_2 insight functions

Six rule-based functions (`server/insightFunctions.ts`):

- `compare_mean` (selection vs. rest)
- `correlation` (price–rating)
- `outliers` (> 2σ)
- `category_share` (over-representation lift)
- `trend` (linear slope per year)
- `extreme_items` (top or bottom k)

Each returns a description, a value, and the supporting row ids. The ids anchor the annotations.

## Layout, styling, and interaction details

- **Layout.** A header holds the task field, the Onboarding button, and the Report view toggle. Below it is a 2×2 grid of views, with the assistant chat on the right (370 px) and the interaction stream along the bottom. The report view replaces the view grid.
- **Annotations.** Numbered badges sit at the centroid of the supporting items (scatter), on the bar of the dominant city (bar), or at the median month (timeline). The numbered texts appear in a band under the chart and in a list above the table. Numbering is shared across views. Colors: orange for direct insights, blue for question findings, black for answers.
- **Highlighted views (P4).** Source points get a black outline, black inner bars appear in the bar chart and timeline, and table rows turn yellow and move to the top. The answer is also added as an annotation, and the target view gets a dark frame. A *Clear answer highlight* button undoes all of this.
- **Selection feedback.** Unselected points fade. The bar chart and timeline overlay the selected counts in orange. The table lists the selected rows.
- **Interaction stream.** One row per round, with one card per step: a thumbnail of the first screenshot, the question or the selection, and counts. A red top border marks a direct step and a blue one a question step. Hovering a card lists its insights.
- **Report view.** Slides at 16:9 with Prev and Next controls, plus *Draft* and *LaTeX* tabs and *Download .tex*. A stage indicator shows extract, draft, translate, and render.
- **Tour start (`tour_start`, categorical).** *Start tour* begins at step 1; clicking a step in the list starts there. The tour is generated in the background when the app loads, so it is ready when the analyst clicks Onboarding.

## Verification

- `npm run typecheck`, `npm test` (8 tests), and `npm run build` all pass.
- `npm run smoke` and a headless-Chromium walkthrough ran all five processes against the real `claude` CLI. Every transformation was reachable. Screenshots are in `docs/screenshots/`.
- Fixed during verification:
  - An effect returned the Promise from `scrollIntoView`, which broke React's effect cleanup.
  - Express 5 rejected the `*` route syntax.
  - The answer used "$" for EUR prices.
  - The renderer dropped `\ ` spaces.
  - The model leaked internal insight ids into its explanations.

## Did the design remind me of a published system?

Yes. The design closely matches **LEVA: "Using Large Language Models to Enhance Visual Analytics"** (Zhao et al., IEEE TVCG, 2024). LEVA adds LLM support to existing VA systems in three stages:

- onboarding, with a generated tour of views and encodings
- exploration: insight recommendation from interaction context, including direct insights via analytical functions and question-driven exploration, plus free questions
- summarization: reports from a selected path in an interaction-history stream

I did not consult the paper or any source. These choices came partly from my memory of it rather than from the design:

- **Calling the history view an "interaction stream" laid out as rounds of step cards**, and presenting the report as slides built from selected steps with screenshots. The design does name `interaction_stream` and LaTeX slides; the card-and-thumbnail look is my own guess, though recall may have shaped it.
- **Organizing processes 2 and 3 as two modes of one chat panel that react to every view selection.** The design says this partly; my memory that LEVA's chat sits beside the views reinforced it.
- **The tour as a spotlight overlay on the existing interface.** In my recollection, LEVA used an existing tour library. I wrote my own instead, so only the general idea comes from memory.
- **Rule-based insight functions such as mean comparison, correlation, outliers, and trend.** I recall LEVA using a catalog of statistical insight functions, and that shaped what I picked. The specific six functions and their implementations are mine.

Choices that did *not* come from LEVA:

- the hotel-review dataset and its views (as far as I remember, LEVA was shown on other VA systems)
- the HTML Beamer renderer
- all prompts, schemas, and the insight-type vocabulary
- the progress UI and all styling
