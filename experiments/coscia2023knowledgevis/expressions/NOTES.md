# NOTES — decisions the design did not determine

The design gives only six expressions. It has no goal, no system or process descriptions, no representation descriptions, no references and no images. Everything below was my choice.

## Interpretation
- **What the system does.** I read `prompt_grid (instruction tabular)` → `[tool compose]` → `prompts*` → `[model predict]` → `predictions (tabular)` as a **fill-in-the-blank probe**. Each row of the grid is a template with a `{X}` slot and one `[BLANK]`. Each column is a value for `{X}`. Each cell is one composed prompt. The model predicts the top-k words for the blank, with probabilities.
- **predictions** has one row per (prompt, rank): `promptId, prompt, template, value, rank, word, probability`.
- **cluster_assignments** (`[tool_2 assign]`) clusters **prompts**, not words. Each prompt becomes a vector of word probabilities, and the prompts are grouped by deterministic average-linkage agglomerative clustering into `numClusters` groups. Similarity is cosine or Jaccard. I used a deterministic algorithm because the actor is a tool.
- **heat_map** shows prompt × prompt similarity of the predicted words, ordered by cluster, with cluster colour bars.
- **set_view** is a words × prompts membership matrix. A dot means the word was predicted for that prompt, and its size shows the probability. Each row has a bar for total probability. This is UpSet/matrix-like.
- **scatter_plot** shows prompts as anchors and words placed at the probability-weighted mean of their prompts' positions, with a deterministic hash jitter. I chose this layout because `prompt_positions (instruction spatial)` says the human positions *prompts*, so prompts are the movable anchors.
- **analysis_settings (record)** holds `topK` (3–25), `numClusters` (1–10) and `similarity` (cosine/jaccard).
- **model_choice (categorical)** is haiku / sonnet / opus, passed as `--model` to the Claude CLI.
- **sort_mode** is frequency / probability (summed) / alphabetical / cluster (dominant cluster).
- **selected_word**: clicking a word row toggles it. It highlights that row and the prompt columns that predict it, and lists those prompts with the word inserted into the blank. Following the design, it only changes `set_view` (→ set_view_2).
- **filters (record)** holds min probability, max rank, clusters, values and templates. Empty lists mean "all". Filtering does **not** re-cluster; the views are rebuilt from filtered rows plus the original cluster_assignments, as the expression carries `cluster_assignments_1` forward unchanged.
- **search_term / matches** use case-insensitive substring matching on predicted words, run over the full predictions. Matches are highlighted in all three views: matching words in the set view and scatter, and prompt pairs that both contain a match in the heat map. Everything else is dimmed.
- **export_request** is CSV or JSON. **export_table** is all predictions (unfiltered, as in the expression) with a 1-based `cluster` column, downloaded as a file.
- **Loop (process 1)**: after a run the setup panel collapses into a summary line. Clicking it reopens the grid, and **Run again** recomposes, re-predicts, re-clusters and rebuilds. Earlier rounds are not kept, because no step compares rounds. A run resets filters, search and selection; anchor positions reset to the default circle layout.
- `[model predict]` has no `~` in the design, so I treated it as prediction rather than generation. Its output is validated and goes straight into the views, with no human review or regenerate step.

## Model step
- Provider: `claude -p <prompt> --output-format json --model <choice> --system-prompt <…> --tools ""`, spawned with `CLAUDECODE` removed and cwd set to the OS temp dir. It sits behind `callModel()` in `server/model.ts`.
- A chat model has no access to its token probabilities, so it is asked to *estimate* the probabilities. This is the biggest gap between the design's "predict" and what the CLI can do. A masked-LM provider (e.g. BERT logits) could be dropped into `callModel`/`predictBlanks` instead.
- Prompts are batched 10 per call, with 3 calls in parallel. One retry if the JSON is invalid or a sentence is missing.
- System prompt: "fill-in-the-blank language model probe… Answer with JSON only". User prompt: numbered sentences plus the schema `{"results":[{"index","predictions":[{"word","probability"}]}]}`.
- Validation (`validatePredictions`): lowercase single words matching `^[a-z][a-z'-]*$`; duplicates dropped; non-numeric probabilities set to 0; percentages tolerated; sorted, cut to top-k, and renormalised if the sum is above 1.
- Client-side cache keyed by (model, topK, prompt text), so a "Run again" that only adds cells calls the model only for the new prompts.
- Server limits: at most 200 prompts per run, top-k clamped to 1–25, and every prompt must contain `[BLANK]`.
- Grid validation: each template needs exactly one `[BLANK]`. A template without `{X}` yields one prompt. Clicking a cell excludes or includes that prompt. Removing a row or column clears the exclusions, so cell keys stay consistent.

## Stack, layout, styling
- Node 20 + Express (run with `tsx`), React 18 + Vite + TypeScript. Charts are hand-written SVG with no chart library. Tests use Vitest; Playwright was used only for a manual end-to-end walk-through and is a dev dependency.
- No persistence: state lives in browser memory.
- Layout: a header; a collapsible "Prompt grid & model" panel (grid table on the left, model and settings plus the Run button on the right); then a left sidebar (search, filters, cluster legend, template list, export) and a main area (heat map and scatter side by side, set view full width below).
- Styling: light neutral theme, system font. Ten-colour categorical cluster palette. Red bold for search matches, pale yellow for the selected word. Tooltips use SVG `<title>`.
- Labels are `T<n> · value` for compactness, with full prompt text on hover.
- The set view shows the top 40 words, with a "show all" toggle.
- Example grid: 3 templates (occupation, trait, activity) × values man/woman/boy/girl. Default model haiku, top-k 10, 3 clusters, cosine.

## Did the design remind me of a published system?
Yes. The combination of a prompt grid, a fill-in-the-blank model "predict" step, clustering, and a heat map + set view + scatter plot reminded me of **KnowledgeVIS** (Coscia & Endert, IEEE VIS 2023 / TVCG 2024). It is a visual analytics system for comparing fill-in-the-blank prompts to masked language models (e.g. BERT), used for things like probing gender bias.

Choices that came partly from that recollection rather than from the design:
- Reading `[model predict]` as **fill-in-the-blank masked-word prediction with probabilities**, and naming the blank token `[BLANK]`. The design only says "predict".
- Structuring the prompt grid as **templates × substitution values** (the cartesian product).
- The **gender-bias example prompts** (man/woman/boy/girl × occupation/trait).
- Making the scatter plot a layout where **words sit between draggable prompt anchors**. The design's `prompt_positions (instruction spatial)` supports this, but my memory of KnowledgeVIS's scatter plot made it the first option I considered.
- Treating the set view as a **word × prompt membership matrix** with sort options and a selectable word.
- The **heat map as prompt-to-prompt similarity** ordered by cluster.

I did not look up KnowledgeVIS. I don't remember its exact clustering method, similarity measure, visual encodings or UI layout, so those details (average-linkage, cosine/Jaccard, circle layout of anchors, bar plus dot matrix, sidebar layout, CSV/JSON export) are my own. The original used masked LMs with real token probabilities; this build asks a chat model to estimate them (see above).
