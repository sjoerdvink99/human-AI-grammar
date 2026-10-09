# NOTES — decisions the design did not determine

The design fixed the processes, actors, representations and their one-line descriptions. Everything below is my choice.

## Stack and infrastructure
- **Stack**: Node 20 + Express + TypeScript backend run with `tsx`; React 18 + Vite frontend; zod for schemas; vitest for tests. No UI kit, hand-written CSS.
- **Persistence**: none on the server. Client state is mirrored to `localStorage` (one key), with a "Start over" reset.
- **Model provider**: a single `callModel()` (`server/model.ts`) that spawns `claude -p --output-format json --json-schema … --tools "" --no-session-persistence --system-prompt …` with `CLAUDECODE` removed. It reads `structured_output`, falls back to pulling JSON out of `result`, validates with zod, and retries once. Model aliases per role: model_1 `sonnet`, model_2 `haiku`, model_3 `sonnet` (env-overridable).
- **model_2 (embedding model)**: no embedding model is reachable through the CLI, so the language model acts as one. In a single call it defines 16 semantic axes for the batch and scores every text 0–10 on each. The vectors are normalized, so they are only comparable within one batch, which is all the ranking needs. If the call fails, a deterministic hashed bag-of-words embedding is used and the UI says so.
- **model_3 (image generation model)**: no image model is available, so Claude writes an SVG illustration (flat, abstract, no text, 400×300 viewBox). The output is sanitized (scripts, `<text>`, `foreignObject`, event handlers and external hrefs stripped) and validated by rendering it with `@resvg/resvg-js`. It is rasterized to PNG for PowerPoint.
- **tool_1**: the design names a Python Scholar library. I used a Node scraper of the public profile page (`cheerio`, up to 200 papers, sorted by date) so the app needs no Python. A built-in fictional 16-paper profile (`demo`) is included because Scholar often rate-limits scraping. Abstracts are not fetched; only title, authors, venue, year and citations.
- **tool_2**: deterministic scoring with weights 0.3 × coverage (each selected paper assigned exactly once), 0.3 × coherence (mean cosine between a paper and its cluster theme), 0.2 × distinctiveness (1 − mean pairwise theme similarity), and 0.2 × grounding (contribution vs. theme centroid). The top 4 are chosen by MMR (λ = 0.7) over contribution embeddings so the four are diverse. Intent is not used in scoring, because the design drops `intent_1` from the state after generation.
- **tool_3**: `pptxgenjs` with a 16:9 widescreen layout. All text is in normal, editable text boxes, and the framework diagram is drawn with native shapes and connectors. The HTML preview and the .pptx share one geometry module (`shared/slideLayout.ts`).

## Data formats
- `papers`: `{id, title, authors, venue, year, citations}`, with ids `p1…pN`.
- `paper_topics`: `{categories:[{id,name}], assignments:{paperId→categoryId}}`. Papers the model leaves out are put in "Other".
- `framework`: `parallel | linear | coordinate | circular`. My interpretations:
  - parallel: co-equal threads, 2–4 clusters
  - linear: ordered progression with arrows, 2–5 clusters
  - **coordinate**: a core theme plus satellite themes linked to it (hub-and-spoke), 3–5 clusters. This term was the most ambiguous; I did not use a 2-axis grid.
  - circular: a ring with arrows that loops back, 3–5 clusters
- `framework` is one piece of state shared by top-down and bottom-up, since the design says both "work with framework".
- Perspective record: `{id, source, framework, contribution, clusters:[{id, theme, description, paperIds}], paperTitles}`. I added `paperTitles` so later steps (refine, slide composition) only need the perspective itself, as the design's states imply.
- `locked_fields`: `{contribution: bool, clusters: {[id]: {theme: bool, papers: bool}}}`. Theme and description lock together.
- `paper_grouping`: `[{id, label (optional working label), paperIds}]`, ordered. Group order is the narrative order.
- `slide`: `{id, kind, title, framework?, contribution?, clusters?[{theme, description, papers[]}], narration?, illustrationSvg?}`.
- Rationale strategies: the two named in the design (expert quotation, historical trend) plus three I added: problem stakes, future vision, analogy.

## Generative-output handling (`~`)
- **Candidate generation**: the model drafts 8 candidates in one call. The code drops unknown paper ids and keeps each paper in only one cluster. Candidates outside the framework's cluster range are dropped if at least 4 remain. Unassigned papers are shown in an "unassigned" tray in the editor.
- **Lock enforcement**: locks are enforced in code (`applyLocks`), not only in the prompt. Locked parts are copied back from the input, locked papers can't be moved, papers the model drops return to their original cluster, and cluster ids and order are fixed during regeneration.
- **Bottom-up grouping**: the model never moves papers. Assignments are copied from the user's grouping, and the model only writes themes, descriptions and the contribution. In process 5 the papers locks default to on, and the user can turn them off.
- **Progress for process 2**: the four automated steps stream as NDJSON, and the UI shows a stage pipeline (Draft → Embed → Score → Pick top 4).
- **Loop history (processes 3 and 5)**: each regeneration stores the edited version and the regenerated version as history entries (v1, v2, …), and any of them can be reverted to.
- **Regeneration and failures**: "Suggest new perspectives", "Suggest again from my groups", "↻ Regenerate" for rationale, and "↻ Illustration" on a slide. If illustration generation fails, the user can still "Compose without illustration".
- **Replacing work**: choosing a different spark, or regenerating the bottom-up perspective, asks for confirmation before it replaces the current perspective and its history.
- **Rationale prompt**: it forbids invented quotes, statistics and citations, and asks for `[bracketed placeholders]` instead.

## Model prompts (summary; full text in `server/steps.ts`, `server/tools/embed.ts`)
- **Shared model_1 system prompt**: helps researchers organize publications into narratives; concise academic English; never invent papers; JSON only.
- **Topics**: 3–8 categories with names of 2–5 words, each paper in exactly one category, using the intent.
- **Candidates**: intent + framework definition + the paper list. Each candidate has a 1–2 sentence "My research…" contribution and ordered clusters (theme of 2–6 words, a one-sentence description, paper ids). Candidates should vary in angle.
- **Regenerate**: the perspective as JSON with lock flags. Rewrite only unlocked parts, keep cluster ids and order.
- **Bottom-up**: the groups in order, with optional working labels. Do not move papers; write a theme and description per group and a contribution.
- **Illustration** (model_3 system prompt): an "image generation model that outputs SVG", flat abstract editorial style, no text.
- **Rationale**: a 90–150 word spoken narration following the chosen strategy, plus a slide title of at most 8 words.
- **Embedding**: define 16 axes, then return one 16-dimensional vector per text.

## Layout and interaction
- **Layout**: dark left sidebar with steps (1 Collect, 2a Top-down, 2b Bottom-up, 3 Rationale, 4 Slides) and the main panel on the right. Top-down and bottom-up are separate tabs, because the design treats them as separate processes.
- **Process 1**: retrieval and categorization run as one action ("Retrieve & categorize papers"), because the description says the system does both. Topic cards have editable names, a move-to-topic dropdown on each paper, a select-all checkbox per topic, and an "Add topic" button.
- **Framework picker**: four cards, each with a small node-link diagram.
- **Spark cards**: contribution, framework diagram with the themes, theme list with paper counts, four score bars and the total.
- **Editor**: an editable contribution textarea; cluster cards colored by index; lock toggles; papers moved by drag-and-drop or a dropdown.
- **Bottom-up board**: an "Ungrouped" tray and group cards with drag-and-drop, reorder (↑↓), add and remove, plus a warning when the group count doesn't fit the framework.
- **Process 8**: rationale mode is offered only for the bottom-up perspective, exactly as the expression says (`bottomup_perspective_1` is its input), even though the prose says "a narrative perspective". The bottom-up editor has a "Develop rationale →" button. Clicking a strategy generates immediately, and the narration and title can be edited before confirming.
- **Slides view**: slide previews at true 16:9 proportions, with title, contribution, themes, descriptions and narration editable in place; checkboxes for chosen_slides; delete; and "Export .pptx". New slides are chosen by default.
- **Slide titles**: "Research narrative — {Framework}" for top-down and "My research narrative — {Framework}" for bottom-up, both editable.
- **"↻ Illustration"**: regenerates from the current state of the perspective, which may have been edited since the slide was made.

## Verification performed
- `npm run typecheck`, `npm test` (5 unit tests: lock enforcement, scoring and selection, Scholar parsing, SVG sanitizing, deck building) and `npm run build` all pass.
- Live API walk-through of processes 1–9 against the real Claude CLI: topics, 8 candidates → model_2 embeddings → scores → 4 sparks, locked regeneration (locks held), bottom-up generation, bottom-up regeneration (papers kept), two illustrations, three slides, rationale, and a .pptx export (~165 KB).
- Playwright run of the UI covering processes 1, 2, 3 and 4 (including drag-and-drop), plus the slides and rationale views. No page errors.
- The exported .pptx was not opened in PowerPoint (no renderer available here). Its validity was checked only by its zip signature.

## Did the design remind me of a published system?
Not a specific one I can name with confidence. The goal, helping researchers turn their publication list into a coherent research narrative with framework types, contribution statements and slides, suggests a recent HCI paper on research-statement or job-talk narrative support, but I do not recall its name or details. The word **"sparks"** for the top-ranked candidates reminded me of *Sparks: Inspiration for Science Writing using Language Models* (Gero, Liu & Chilton, DIS 2022). That system is about sentence-level inspiration for science writing, not this workflow, and I took nothing from it beyond recognizing the term.

All choices above came from the design text and my own judgment, not from knowledge of an existing system. That includes the meaning of the four frameworks (notably "coordinate" as hub-and-spoke), the scoring formula, MMR for diversity, lock granularity, SVG as the image medium, and the slide layouts.
