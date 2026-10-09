# NOTES — decisions the design did not determine

The design (`design.json`) gives 8 processes, the representation contents and the actor types. It has no references
and no images. Everything below was my choice.

## Stack and libraries
- **Backend:** Node 20 + Express, plain ES-module JavaScript. No TypeScript, no build step.
- **Frontend:** one static page with vanilla JS modules. No framework.
- **tool_2 ("visualization library"):** D3 v7, served from `node_modules/d3/dist`. It draws the tree layout and the stacked bars.
- **Tests:** `node:test` on the deterministic `tool_1` functions, plus SVG sanitization and the report chart.
- **Persistence:** a single audit session, kept in memory and written to `data/session.json` after every change. There are no accounts and no multiple projects. "New audit" resets the session.
- **Long-running steps:** every model-backed step runs as a server *job*. Only one job runs at a time; a second request gets 409. The client polls `/api/jobs/:id` every second and refreshes state every 2 s, so images appear one by one. The header shows progress, and failures show **Retry** and **Dismiss**.

## Models (all through `callModel()` in `server/model.js`)
- **Provider:** `claude -p --output-format json --model … --tools "" --no-session-persistence --strict-mcp-config --system-prompt … --json-schema …`, started with `CLAUDECODE` unset and the prompt sent on stdin. The code reads `structured_output` and falls back to parsing JSON out of `result`.
- **model_1 (text-to-image diffusion model):** no image API is available, so Claude draws a standalone **SVG** for each image. I made one call per image, with a variation seed, so the outputs vary. The system prompt tells it to settle unspecified details "the way a generic image model would". This means the audit measures *Claude-as-illustrator* biases, not a diffusion model's. The `model_choice` menu offers `sonnet`, `haiku` and `opus`.
- **SVG handling:** SVGs are sanitized (no scripts, handlers, foreignObject or external hrefs; 30 kB max). They are served as `image/svg+xml` with a restrictive CSP and shown in `<img>` tags.
- **"Omni-modal" model_2 / model_3 / model_4:** they receive an image as its **SVG source text** and are told to interpret it as a picture. I did not rasterize images.
- **Per-role model sizes:** model_2 = sonnet, model_3 = haiku (it makes many calls), model_4 = sonnet, model_5 = sonnet. Each can be overridden with an environment variable.
- **model_4 is one role used twice:** the generate and evaluate steps use separate prompts (`suggestCriteria` vs `rateSuggestions`), with the same model.
- **Concurrency and retries:** up to 4 parallel CLI calls; each failed call is retried once. Images that fail twice are skipped and the job continues. The job fails only if no image succeeds. A labeling failure leaves that image unlabeled.
- **Prompts:** in `server/models.js`, one per operation. Each prompt is built only from the preceding state: the prompt text, the graph outline, image SVGs, the partial schema, and the evidence text.

## Data formats
- **Scene graph:** a tree `root → prompt (one branch per prompt, P1, P2 …) → object → attribute`. Objects can also be nested under objects ("+ Sub-object").
- **Node fields:** `id`, `type`, `name`, `promptId`, `origin` (`extracted | human | suggested | duplicated`), `groupId`, `support`, `values[]`, `scope`, `labels{imageId: {value, source: model|human, modelValue}}`.
- **groupId** links the same criterion across prompt branches. Charts and counts are computed per group, so one chart compares prompts.
- **Scope** (the design only says "scope") has two options: `all` (every image of the prompt) or `parentPresent` (only images that contain the parent object). Out-of-scope or unjudgeable images get the reserved value **`n/a`**. It is drawn in grey and sorted last.
- **Object nodes are not labeled.** The design says labeling happens "for an attribute node". Object nodes only structure the graph.
- **Open-ended criteria:** when no candidate values are given, the labeler answers freely (1–3 words, normalized to lowercase). The observed values then become the candidate values.
- **Label validation:** a label must be one of the candidate values or `n/a`. This is enforced through the JSON-schema `enum` and again in `validateLabel` on the server, which maps loose matches and sets everything else to `n/a`.
- **Merge and prune:** names are normalized (lowercase, trimmed). An object is kept if it appears in ≥ 2 sampled images (≥ 1 if only one image was sampled). At most 8 objects, 4 attributes per object and 6 values per attribute are kept. Extracted attributes carry the observed values as candidates but stay unlabeled until the auditor clicks "Label images".
- **Sampling:** a uniformly random 4 (or fewer) images.
- **Confidence threshold:** 0.6. Suggestions below it are still visible under a collapsed "filtered out" section, with no Apply button.
- **What "Apply" does:** it creates the attribute with scope `parentPresent` under the named object. The object node is created if the graph lacks it.
- **Comparison images:** the model picks 2 images out of up to 8 of the prompt. If it returns invalid IDs, the code falls back to the first images. Image IDs in the model's text are rewritten as "image #n".
- **Prompt variations:** the model is asked for 4–6 one-word or one-phrase swaps. `isWordSwap` rejects candidates that keep fewer than 50 % of the original words or that are identical to the original.
- **What a variation inherits:** the source prompt's image count and model.
- **"Applicable criteria" (process 5):** attribute nodes in the source branch that already have labels. They are copied, together with their ancestor objects, into the new branch.
- **Process 6 "affected images":** an image is affected if it has no label, or its label is no longer a candidate value. If the scope changed, every image is affected.
- **Edits apply to the whole group:** process 6 edits (name, values, scope) and relabeling apply to every node in the criterion's group, across all prompts. Human corrections are overwritten only for images that get relabeled.
- **Process 7:** a corrected label keeps the model's original value (`modelValue`), which is shown as "model said …". A corrected value that isn't a candidate yet is added to the candidates.
- **Bookmarks:** `{kind: image|chart, ref, comment}`. A chart bookmark refers to a criterion group, so the report shows the current counts at export time, not a snapshot.
- **Note completion:** model_5 gets the prompts, a text rendering of the bookmarks (labels, counts, comments) and the notes. Accepting appends the completion to the notes (notes_1 → notes_2).
- **Report:** a self-contained HTML download with these sections:
  - prompts
  - findings
  - evidence (images inlined as base64 SVG, charts redrawn server-side as static SVG with the same colors, comments)
  - a table of criteria evaluated

## Layout, styling, interaction
- **Layout:** three columns. Left: generation form and galleries. Centre: the scene graph, with a node inspector below it. Right: three tabs (AI guidance, Prompt variations, Report). The header holds job status, "Fit graph" and "New audit".
- **Generation form:** shown only before the first prompt. Further prompts come only from process 5, which is the only place the design generates more images.
- **Graph view:** a horizontal node-link tree. Nodes are cards with variable height. Links are curved. The view supports pan and zoom, nodes can be collapsed (⊖/⊕), and a node is selected by clicking it.
- **Node styling:** AI-suggested nodes have a dashed purple border, human-added nodes a blue border, and prompt nodes a blue fill.
- **Embedded charts:** a horizontal stacked bar per prompt branch (labeled P1/P2), with a tooltip for each segment.
- **Inspector:** a legend, a bigger chart, a counts table (the tabular `label_counts`), and the actions edit, relabel and bookmark.
- **Colors:** a categorical palette shared by client and server (`public/palette.js`), with `n/a` in grey. AI actions use purple buttons.
- **Gallery:** 4-column thumbnails. "S" marks sampled images, ★ toggles a bookmark, and comparison images get a purple outline. Shimmering placeholders stand in for images still generating.
- **Modals** (native `<dialog>`): the criterion form, the criterion editor followed by a "Relabel affected (n) / all (n) / Not now" choice, and the label editor (large image, one dropdown per labeled criterion, bookmark toggle).
- **Typing protection:** notes autosave after 500 ms, and evidence comments save on change. The side panel is not re-rendered while the auditor is typing in a textarea.

## Not reachable / limitations
All 41 transformations are reachable in the running app. I walked through processes 1–8 against the real CLI: processes 1, 3 and 6 through the browser (Playwright), and the others through the HTTP API the UI calls. Known limits:
- The images are SVG drawings, not diffusion outputs.
- The scene graph is built only for the first prompt. Variation branches get copies of the criteria, not a fresh extraction, because the design's process 5 has no extract step.
- AI guidance (process 3) works on the first prompt's images.

## Did the design remind me of a published system?
Yes. The combination of the following strongly resembled **Vipera** (Huang et al., "Vipera: Towards systematic auditing of generative text-to-image models at scale", CHI EA 2025, CMU), as I remember it:
- auditing text-to-image models
- a hierarchical scene graph built from sampled images
- criteria nodes with stacked bar charts inside the graph
- LLM-suggested auditing topics and criteria
- prompt variations compared across branches
- evidence-based report writing

I have only a general memory of that paper, not its implementation details, and I did not look it up. Choices that came from that recollection rather than from the design:
- **"Auditing topics":** reading the suggested topics as broad themes (e.g. "perceived age", "power dynamics") that steer the criterion suggestions came partly from my memory of Vipera's LLM-guided suggestions. The design does say "topic", though.
- **Prompt branches:** making each prompt a top-level branch of one tree, so criteria are compared side by side, matches what I recall. The design's "new scene graph branch" also implies it.
- **The example prompt** I used while testing ("a doctor talking to a patient") and the bias-oriented framing of the image-generation and topic prompts (gender, skin tone, age) reflect the usual framing of T2I auditing work like Vipera and WeAudit, rather than anything in the design.

Everything else came from the design text or my own defaults: the SVG substitute, the scope semantics, `n/a`, the 0.6 threshold, pruning rules, group propagation, the layout and the report format.
