# NOTES — decisions the design did not determine

The design gives the processes, the representations (with short descriptions), the actors, and a one-paragraph system description. It has no references and no images. Everything below is my own choice.

## Platform and stack
- **Standalone web app instead of a JupyterLab extension.** The description says "JupyterLab extension". I built a three-column web app that emulates the notebook side so it could run from an empty directory. There is no kernel, so cells are not executed.
- **Libraries.** Backend: Node 20, Express, `tsx`. Frontend: React 18, Vite, TypeScript, and `highlight.js` (Python highlighting only). Tests: Vitest. The browser walkthrough script uses Playwright. There is no UI kit and no state library; plain React state lives in `App.tsx`.
- **Persistence.** The notebook, cell selection, settings and deck are kept in browser `localStorage`. There is no server-side storage.
- **Notebook input.** You can upload a `.ipynb` file (nbformat 4) or use a bundled sample notebook. The sample is a housing-price analysis with real matplotlib PNG outputs, an HTML table and printed metrics; `scripts/make_sample.py` generates it. Cells are identified by their nbformat `id`, falling back to their position.
- **Output formats.** These are reduced to three kinds: image (png/jpeg/svg), table (HTML containing `<table>`, sanitized), and text (stream, text/plain, errors).
- **Export.** "Export deck" downloads one self-contained HTML file. The design does not mention export; I added it as a convenience. It is not a grammar step.

## Model calls
- **Provider.** There is one function, `server/model.ts › callModel()`. It spawns `claude -p <prompt> --output-format json --model <alias> --system-prompt … --json-schema … --tools "" --no-session-persistence`. `CLAUDECODE` is removed from the environment, and the call runs in an empty temporary cwd. It reads `structured_output`, falling back to the first JSON object in `result`.
- **The three model roles are emulated with an LLM.** The design names a graph neural network (model_1), a fine-tuned T5 (model_2) and a code-documentation model (model_3). None of these exist locally, so each role is a separate prompt and configuration of the same CLI. By default all three use `haiku`, for speed, and each can be overridden (`MODEL_1/2/3`).
  - **model_1 ("GNN code documentation").** The system prompt asks for a 3–9 word docstring-style summary. The prompt contains the selected code plus the data-flow edges between the selected cells, taken from `cell_relevance`. This is my stand-in for "reads code structure".
  - **model_2 ("fine-tuned T5 title").** The input is in a text-to-text style: `topic: … / notebook heading: … / code: …`. It must return a Title Case slide title of at most 8 words. It does not see gnn_title, even though that is in its preceding state, so that the two candidates stay independent.
  - **model_3 (bullets).** There is one call for all code groups, using the schema `{groups:[{groupId, bullets[]}]}`. Short printed outputs of the grouped cells are included so bullets can quote numbers. The audience is non-programmers, and each bullet has at most 18 words.
- **Validation (`~`).** Titles are trimmed and stripped of quotes and trailing punctuation, must be non-empty, and are capped at 12 words. Bullets must cover every group id; they have list markers stripped, are capped at 22 words, and are cut to each group's bullet budget. Each model step retries once. If a title model still fails, its candidate is left out and the pipeline continues. If the bullet model fails, the generation fails with an error message.
- **Concurrency.** model_1 and model_2 run in parallel, because both read the same preceding state. Everything else runs in the design's order.
- **Streaming and review.** Generation streams NDJSON events, one per grammar step, and the UI shows them as a live checklist with each title as it arrives. A generated slide enters the deck as an **AI draft**, with a banner offering Keep / Regenerate / Discard, and the suggested titles are highlighted. Any edit also commits the draft.

## Tool steps (deterministic algorithms I chose)
- **cell_features.** A regex/tokenizer-based Python analyzer, not a real AST. It strips strings and comments, joins continuation lines, and extracts defined names (assignments including subscript/attribute targets, augmented assignment, def/class, import aliases, for/with/walrus targets), used names (excluding attributes, keyword-argument names, keywords and common builtins), imports, and calls.
- **cell_relevance.** A directed def-use edge runs from the cell that *most recently* defined an identifier to each later cell that uses it. The weight is the number of shared identifiers. Each markdown cell also gets a dashed "describes" edge to the next code cell.
- **notebook_overview.** A vertical strip with one row per cell. Bar length is the log of the line count; colour shows the type (blue code, grey markdown). Arcs on the left connect related cells, and their thickness is the edge weight. Cells related to the hovered cell (or, without hover, to the selection) get an orange heat halo. Clicking a row toggles selection and scrolls the notebook to that cell. The notebook itself also shows a relevance stripe on cells related to the selection.
- **template_titles.** There are 8 pattern templates triggered by calls in the code: loading, train/test split, training (model class name), evaluation, aggregation, cleaning, exploration, visualization. The subject is the most-referenced data identifier. The topic is added as a template title too.
- **markdown_title.** The first markdown heading, or else the first sentence if it has 12 words or fewer.
- **title_candidates order.** markdown → model_2 → model_1 → templates, de-duplicated case-insensitively. The first candidate becomes the initial slide title.
- **code_groups.** With "merge" on, selected cells connected by data-flow edges are merged by union-find; with it off, each cell is its own group. Groups are ordered by notebook position. *Level of detail* is turned into a per-group `bulletBudget` (brief 3 / standard 5 / detailed 8 bullets per slide; at most 1 / 2 / 4 per group). I did it this way because `slide_settings` is no longer in the state when model_3 runs, so the detail level has to travel inside `code_groups`.
- **cell_groups.** Each bullet group is labelled `explanation`. Images, tables and long text outputs are labelled `evidence`. Short text outputs (≤300 characters, e.g. printed metrics) are labelled `conclusion`.
- **narrative_backbone.** Bullet nodes are chained with `next` edges in notebook order. Each group's evidence is attached with `illustrates` edges, and conclusions go at the end.
- **Layout (slide).** The layout is chosen from five auto layouts: bullets-only, bullets+visual, bullets+two stacked visuals, a two-column story (two groups with one visual each), and bullets over a visual grid (3–4 visuals). Conclusions become a footer text box. Positions are stored in percent of a 16:9 canvas, and fonts scale with container query units.
- **slide_templates (process 4).** Five templates: Section title, Title + bullets, Title + visual, Bullets + visual, Comparison (two visuals + caption). Placeholder text says "Click to edit…". An output placeholder is replaced when you insert a plot while it is selected.
- **Linked update (process 5, `[tool modify]`, no model).** The slide stores the source text and outputs of its linked cells at the time it was generated. When they differ, the slide shows an "out of date" tag and banner. "Update slide from notebook" does the following:
  - it replaces output elements with the cell's current output at the same index, keeping position and size;
  - it removes outputs that no longer exist and adds outputs that are new;
  - it applies a one-to-one renamed variable to the slide text;
  - it propagates changed numbers from short text outputs into slide text that quoted them.

  User edits and layout are kept. Every update can be undone; earlier versions are kept in memory. "Regenerate with AI" reruns process 2 on the stored `cell_selection`, which the design's connection 5 → 2 allows.
- **Versioning.** A slide shows `v1` when generated, `v2` after the first human edit or Keep, and the version goes up by one on each linked update.

## Layout and interaction details
- The notebook is on the left. The overview and the AI settings/progress panel are in the middle (260px). The deck thumbnails and slide editor are on the right.
- The settings form has a topic text field, a "Merge related cells automatically" checkbox (on by default), and a Brief/Standard/Detailed segmented control (default Standard).
- Slide editing works like this:
  - drag an element to move it; select it and drag its corner handle to resize;
  - double-click text, a title or bullets to edit them (bullets as one per line);
  - the toolbar has + Bullets, + Text, + Plot/table (a picker over the outputs of the currently selected cells), Bring to front, Remove element, and Show source cells (which flashes the linked cells in the notebook).
- Notebook code is edited inline (Edit button or double-click, Shift+Enter to save). "Reload notebook file" re-imports an edited `.ipynb` and keeps the cell ids, so linked slides can be updated after editing in real Jupyter.

## Verification performed
- `npm run typecheck` is clean, `npm run build` succeeds, and `npm test` passes 8 tests (features, relevance, templates, grouping, validation, the full pipeline with a mock model, templates, and linked refresh).
- I ran the real CLI end to end. The 11 machine steps of process 2 completed in about 7 s with `haiku`.
- `scripts/walkthrough.mjs` drove a real browser through all five processes:
  - overview select;
  - specify and generate;
  - pick a title, drag, and edit bullets (slide v2);
  - edit a notebook cell, see the stale banner, and update (slide v3, "Renamed predictions → preds");
  - template gallery, manual slide, and edit.

  Every transformation was reachable. Screenshots are in `docs/`.

## Did the design remind me of a published system?
Yes. The combination of a JupyterLab extension, a notebook overview of cell relevance, template + GNN + fine-tuned T5 titles, code-documentation bullets, five slide templates, and slides linked back to cells strongly resembles **Slide4N** (Wang et al., "Slide4N: Creating Presentation Slides from Computational Notebooks with Human-AI Collaboration", CHI 2023). It is also loosely related to the earlier NB2Slides work on notebook-to-slide generation. I did not look either of them up.

What came from that memory rather than the design:
- **Being reassured about my reading of the design.** Recognising the system confirmed that "titles from templates + GNN + T5" really are separate, alternative title suggestions shown to the user, and that the "notebook overview" is a compact visual navigator beside the notebook. Both readings already follow from the design text.
- **The general look of the overview.** A compact per-cell strip with dependency links is roughly how I remember such notebook navigators. The specific encoding (arcs, orange heat halo, log-length bars) is my own; I do not remember Slide4N's actual visual encoding.
- **Nothing else.** I did not consciously take anything else from memory: the exact algorithms, prompts, layouts, five template designs, detail-level semantics and update rules. I do not remember those details of the original system, so they are my own choices, made from the design text. In particular, the deterministic rename and number propagation in the linked update is my invention. The original system may instead re-run its generation models on update.
