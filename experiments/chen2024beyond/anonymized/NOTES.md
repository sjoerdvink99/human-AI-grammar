# NOTES — decisions the design did not determine

The design specifies only the structure of three processes. Its goal, overall description, process descriptions,
representation descriptions, references and images are all empty. **Everything below was decided by me.**

## Domain (the biggest open decision)

* **The design never says what the system is about.** I chose "data insights → data comic". This was the reading in
  which `[tool execute]` on model-written records (r5 → r6) does real deterministic work: the model writes analysis
  specs and code runs them against a CSV. A purely creative-writing reading would have left "execute" with nothing to do.
* Meaning given to each identifier:
  * r1 = analysis question
  * r2 = settings (dataset, audience, tone, number of candidates, focus columns)
  * r3 = example insights
  * r4 = composed analyst prompt
  * r5 = analysis specs
  * r6 = execution results
  * r7 = insight sentences
  * r8 = metric vectors
  * r9 = ranked insights
  * r10 = ranking weights and keyword
  * r11 = chosen insight
  * r12 = data story
  * r13 = storyboard record
  * r14 = selected passages
  * r15 = illustration prompts
  * r16 = SVG illustrations
  * r17 = composed comic strip
* What the two `[model_1 modify]` steps on r5 do: the first **repairs** specs against the dataset schema, and the second
  **sharpens and diversifies** them.
* What `[model_1 modify]` r7_1 → r7_2 does: it **polishes** templated sentences into readable insights.
* A bundled synthetic dataset (`data/cafe_sales.csv`, generated deterministically by `scripts/make-sample.mjs`), plus CSV upload.

## Where I bent "build each prompt only from the preceding state"

* The **repair step (r5_1 → r5_2)** also sees the dataset schema and the problems the validator found. Without them it
  cannot repair column names. The dataset is an environment resource, not a design representation.
* **Polishing (r7_1 → r7_2)** sees only r7_1, so tone and examples (r2, r3) affect the polished text only indirectly:
  r4 asks for spec titles in the requested tone and example style, and the polish prompt keeps "the voice of the headline".
* In P3, **r14 selections carry the storyboard's style and palette** (r13_2) inside their text. That way the
  `[tool compose]` step needs only r14 and still produces prompts in the chosen style.
* **Each r7/r9 text item keeps its spec id** so the pipeline can trace it. Only the text is scored.
* P3 only receives r11_2. When the insight did not mention its context, the story model invented one (in one test run
  it set the story at a "lemonade stand"). Editing r11_2 in P2 to add context fixes this.

## Model provider and prompts

* All model calls go through `callModel()` in `src/server/llm.ts`. It runs `claude -p --output-format json --tools ""
  --system-prompt …`, with the prompt on stdin, `CLAUDECODE` removed, and the working directory set to the OS temp dir.
* model_1 and model_2 have **separate system prompts** (analyst/writer vs. SVG illustrator). Each can be given a
  different model through `MODEL_1` / `MODEL_2`.
* JSON outputs are parsed leniently (code fences and surrounding prose are tolerated), then validated in code. If
  validation fails, the call is retried once with the validation error.
* **Image generation is done by the model writing SVG**, because no image API was available. The SVG is sanitised
  (scripts, foreignObject, event handlers and external hrefs are removed) and shown through `<img>` data URIs.
* Prompt texts live in `src/server/models.ts`. They ask for: N analyses in a fixed JSON format; repair; diversify;
  polishing that keeps the numbers and does not claim causation; a 120–220-word story plus a 3–5-panel storyboard with
  a style and a hex palette; and a 400×300 flat SVG with at most three words of text.

## Deterministic tools

* **Spec language** (my design): filters (`= != > >= < <=`), an optional group-by, aggregation
  (count/sum/mean/median/min/max), sort, and a limit of 1–12. Specs that fail validation produce an error result
  instead of failing the whole run.
* **Templated sentence (r7_1):** title, description, top and bottom group, ratio, overall value and group values.
* **Metrics (r8):**
  * conciseness: 12–30 words is ideal
  * readability: Flesch reading ease
  * specificity: counts numbers and comparison words
  * novelty: 1 minus the highest Jaccard overlap with any other insight
  * keyword match: halves the score when the keyword is missing
  * total: weighted mean of the metrics
* P1 uses equal weights. In P2, re-evaluating and re-ranking happen live on every change to r10, with no "apply" button.

## UI, layout and interaction

* Stack: React 19 + Vite + TypeScript, an Express 5 API run with tsx, vitest, and Playwright for the walkthrough
  script. No state library; there is no persistence beyond the browser session.
* Three tabs. Tabs 2 and 3 unlock once the previous process has produced its output.
* **P1:** an input panel on the left and a pipeline list on the right with one row per transformation. Each row has a
  status dot, expandable output and "re-run from here". Every version is kept and shown: r5_1/r5_2/r5_3 as tables,
  r6 as bar charts, and r7_1 vs r7_2 side by side.
* **P2:** weight sliders (0–3) and a keyword field, ranked cards with metric bars, and an edit textarea with
  "Revert to selected". "Make data comic" starts P3.
* **P3:** the insight with a "Generate / Regenerate" button, then three columns: the story (select text and click
  "Add highlighted passage"), the storyboard editor (title, style, colour pickers, panels you can edit, add, remove or
  revert), and the selection list (tick panels, edit captions of story spans).
* "Illustrate" composes the prompts (shown in a collapsible section), then draws all of them in parallel. Each tile
  has a spinner and its own "Regenerate" button.
* **Composition (r17):** title, layout (strip / 2-column grid / column), add or remove panels, reorder them with ↑/↓,
  edit captions, a live preview and "Download SVG". The panels look like comic frames, with numbered panels and
  captions underneath.
* Changing r9_1 or r11_2 resets the later processes. Earlier rounds are not kept across a full re-run.
* Visual style: a neutral light theme with a single blue accent, chosen arbitrarily.

## Verification

* `npm run typecheck` and `npm test` (7 tests covering the tool steps, SVG sanitising and JSON extraction) both pass,
  and `npm run build` succeeds.
* `scripts/ui-walkthrough.mjs` drove the running app through all 20 transformations with the real CLI. Screenshots
  are in `docs/p1.png`, `docs/p2.png` and `docs/p3.png`.

## Did the design remind me of a published system?

Not of one specific system clearly. I did not recognise the expressions as a particular paper. P1 has the shape of
LLM data-insight pipelines that generate analysis specs or queries, execute them, verbalise and rank the results
(for example, work on automatic insight generation). P3 has the shape of data-comic and storyboard tools that
illustrate selected story segments with an image model and let the user lay out the panels (for example,
DataTales-style and data-comic authoring research).

Choices that came from that general background knowledge rather than from the design:

* reading the domain as data insights and data comics;
* ranking insights by readability and specificity;
* the story → storyboard → panel → layout chain.

The specific spec format, metrics, prompts, the SVG illustrator and the UI are my own choices.
