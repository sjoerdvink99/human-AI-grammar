# NOTES — decisions the design did not determine

The design has seven valid processes and nothing else: no goal, no system or process descriptions,
no representation descriptions, no references, and no images. Every identifier is opaque (`r1`…`r34`).
So everything below beyond the step structure (roles, media, actors, operations, data flow, loops) is my choice.

## Meaning of the representations (inferred)

| id | design type | what I made it |
|---|---|---|
| r1 / r2 | artifact record* / visual* | a reference library: poster records (title, description, creator, year, medium) and one image each |
| r3 | artifact language* | concept keywords: raw (r3_1), filtered (r3_2), merged by the model (r3_3), curated by the user (r3_4) |
| r4 | artifact graph | concept graph: keyword nodes, keyword–item links, keyword–keyword co-occurrence links |
| r5 | instruction language | design brief |
| r6 | artifact graph | the user's mind map (brief, idea, image and attribute nodes); each version is a growth step |
| r7 | selection language | text of the selected mind-map node |
| r8 | artifact numeric | relevance vector of r7 over the r4 concepts |
| r9 / r10 | language* | matched concepts / new idea phrases |
| r11 | selection graph | the selected idea nodes |
| r12 | artifact visual* | library images retrieved for those ideas |
| r13–r16 | selection visual*, record*, selection record*, record* | chosen images → extracted design attributes `{aspect, value}` → chosen attributes → edited "recipe" |
| r17 / r18 | instruction language | model-composed image prompt / user-edited prompt |
| r19 / r20 | visual* / selection visual | generated candidates / the one kept on the map |
| r21–r24 | | the user's own uploaded images, the one selected, its attributes, and the attributes chosen from them |
| r25 | instruction categorical | the aspect used to compare images: overall, color, composition, style, mood, subject, typography |
| r26 / r27 / r28 | numeric* / spatial / selection visual | per-image aspect vectors / 2D positions / the image clicked in the scatter |
| r29 / r30 | selection visual / selection language | the generated image and the prompt phrase being inspected |
| r31–r34 | visual* / numeric* / evaluation numeric* / visual | 3×3 patches / patch and phrase vectors / per-patch similarity / heatmap overlay |

Domain: graphic design (posters). The design names no domain; "records + images → keywords → mind map →
images → attributes → prompt → generation" fits visual-design ideation.

## How the processes come together

- One app with three tabs: **Library** (P1), **Mind map** (P2, P3, P4, P5, P7), **Image space** (P6).
- P1 runs once per library: *Extract keywords* runs model_1 extract → tool_1 select → model_1 modify in a chain, then the user curates and builds the graph. *Normalize again* reruns the generative modify step.
- P2's first round starts automatically after *Start mind map* (compose root → translate → match → expand). Later rounds start when a node is selected and the user clicks *Expand ideas* or double-clicks the node. I added an explicit trigger because selection is also used for P3.
- P3's matched images are attached under the **first** selected idea node.
- P4: the kept image (r20) is attached under the root brief node. Generation makes **3** candidates per round in parallel (3 separate calls with the same prompt and a variation index).
- P5: uploads are attached under the selected idea, or under the root if no idea is selected. P5 ends at a selection (r24), so the same *Add to recipe* button lets those attributes join the P3 recipe.
- P6 maps exactly r12 (library images on the map) + r19 (all generated images), and leaves uploads out because the design does. Selecting an image (r28) shows a preview with *Show on mind map* / *Inspect* links.
- P7 opens as a modal from *Inspect* on any generated image. *Regenerate* adds a new round. All earlier rounds (prompt + images) stay listed, and *Use this prompt* restores any earlier prompt.
- The "model_3" role is shared by expand (P2) and compose (P4), and "model_6" by P6 and P7, so the same model configuration serves both steps of each role. The prompts differ per operation.

## Model steps (all via `callModel()` → `claude -p --output-format json --json-schema …`, CLAUDECODE unset)

| step | prompt summary | output schema / validation |
|---|---|---|
| model_1 extract | "index a library of visual design references… 5–8 concept keywords per record" | `{items:[{itemId, keywords[]}]}`; unknown itemIds dropped |
| model_1 modify~ | "merge synonyms, plural/singular, near-duplicates; every keyword in exactly one group" | `{groups:[{canonical, members[]}]}`; item links rebuilt only from known inputs; keywords the model dropped are kept |
| model_2 translate | "map a design idea into a fixed concept space; 0–1 relevance per concept" | `{scores[]}`; padded/clamped to the concept count |
| model_3 expand~ | path from root, selected node, matched concepts, existing children → "5 child ideas, 2–6 words" | `{ideas[]}`; trimmed, deduplicated against siblings, ≤60 chars, ≤6 |
| model_4 extract~ | "visual design analyst… 4–6 attributes per image, each tagged with an aspect" (images read with the CLI's Read tool after rasterizing to PNG) | `{images:[{attributes:[{aspect∈enum, value}]}]}` |
| model_3 compose~ | brief + mind-map ideas + recipe → "one coherent prompt, 1–3 sentences, ≤70 words" | `{prompt}`; nested-JSON-in-string unwrapped (seen in testing) |
| model_5 generate~ | "image generator that outputs a single self-contained 300×400 SVG poster" | `{svg}`; sanitized (scripts, event handlers, foreignObject and external hrefs removed) |
| model_6 translate | "embedding model: map images and phrases into the same space, 0–1 per named dimension" | `{images[][], texts[][]}`; vector length enforced |

No image-generation, embedding, or vision API was available, so:
- **Image generation** is Claude writing SVG.
- **Embeddings** (model_2, model_6) are interpretable vectors: model_2 scores relevance to each r4 concept, and model_6 scores items on 10–16 named descriptor dimensions per aspect (`DIMENSIONS` in steps.ts). They stand in for CLIP-style embeddings and keep the "numeric" medium.
- Tool calls in the CLI are disabled (`--tools ""`) except for vision steps, which may use only `Read`.
- Outputs are validated with zod; failures show as an error in the status bar and nothing is committed. Generative outputs appear on the map or in the side panel for review. Recipe, prompt and candidates are all reviewed and selected by the user before anything is used.

## Deterministic tools

- tool_1 select: lower-case, strip punctuation, drop stop-words (`poster`, `design`, …) and terms over 3 words or under 3 characters, keep the 80 most frequent.
- tool_1 compose: keyword–item links plus keyword–keyword links weighted by shared items.
- tool_1 match (P2): top 6 concepts with score > 0.15. tool_1 match (P3): items scored by lexical overlap between node text and keywords, plus the node's stored r9 concepts; top 6, excluding items already on the map.
- tool_3 translate: PCA (power iteration, 2 components), normalized to [0,1].
- tool_4 decompose: rasterize with sharp to 480×480, then a 3×3 grid of PNG patches.
- tool_4 evaluate: cosine similarity between each **mean-centred** patch vector and the phrase vector. Plain cosine gave 0.89–0.96 for every patch because all the vectors are non-negative, which made it uninformative. Centring removes what all patches share.
- tool_4 translate: min–max normalize to [0,1], drawn as a spotlight overlay (dimmed low cells, orange outline for cells > 0.75).

## Stack, layout, styling, data

- Node 20, Express, TypeScript run with tsx; React 18 + Vite; zustand; `@xyflow/react` for the mind map; sharp for raster work; multer for uploads; zod; vitest. No d3: the tree layout is custom (leaves stacked, parents centred, columns 250 px apart).
- Layout: top bar with three numbered tabs and the brief chip; Library tab = item grid + vocabulary panel; Map tab = mind map (left) + 380 px "studio" panel (recipe, prompt, generation rounds); Image space tab = 760×520 scatter of thumbnails + preview side panel; P7 = modal.
- Visual style: neutral light UI, orange accent (#e65100); generated images outlined in purple, uploads in teal; attribute nodes tagged with a coloured aspect label.
- Selection: click selects one node; shift/cmd-click adds nodes of the same kind; clicking the pane clears the selection. Double-click detection is done manually because React Flow's re-render swallowed native dblclicks.
- A status bar shows the design step being executed (e.g. `model_3 expand`) with a spinner; errors are shown there.
- Persistence: whole workspace as JSON in `data/workspace.json` (debounced PUT); images in `data/images/`; *Reset* starts over. Optional `POST /api/library/import` replaces the sample library (records with base64 images); there is no UI for it.
- Sample library: 24 hand-written poster records with procedurally drawn SVGs (`server/src/seed.ts`).
- Port 3107 (3001 was occupied on the dev machine).

## Verification

- `npm run typecheck` and `npm run build` pass. `npm test` runs 10 unit tests of the tools, validation helpers and mind-map composition, all passing.
- A headless-browser walk-through (Playwright, outside the repo) drove every process in the real UI with real Claude calls: 77 curated keywords → concept graph; brief → 5 ideas → loop to 15; 3 references; 12 attributes; recipe of 4 with a manual edit; composed + edited prompt; 3 SVG candidates; one kept on the map; an uploaded image with 6 attributes; heatmap for "small canoe"/"harvest moon" (highlighted the right row); regeneration produced round 2; mood space with 9 images, click-to-select. Every transformation was reachable.
- Known limitation: Playwright's zero-delay synthetic double-click does not trigger expansion; two real clicks within 400 ms do.

## Did the design remind me of a specific published system?

Not of one system for certain. The overall shape reminded me of a family of CHI/UIST creativity-support tools for
visual design that I know from the literature:

- **CreativeConnect** (Choi et al., CHI 2024): reference images → extracted keywords → recombination → generated sketches.
- **DesignWeaver**-style "dimension palettes" (attributes extracted from images, grouped by aspect, assembled into a text-to-image prompt).
- **PromptCharm** (Wang et al., CHI 2024) and DAAM-style attention maps: showing which image regions correspond to which prompt words, then refining the prompt. That matches P7.
- Mind-map-based ideation tools that grow ideas with an LLM and attach images to nodes.

Choices that came from this knowledge rather than from the design:
- The **graphic-design/poster domain** and calling the r14/r16 records **design attributes with aspects** (color, composition, style, mood, subject, typography), and the term "recipe".
- Reading **P7 as a prompt-token ↔ image-region heatmap** (patches + phrase embeddings + similarity), and implementing r34 as an overlay on the image.
- Reading **P6 as an aspect-conditioned CLIP-style image map** (embed by chosen aspect, project to 2D).
- Reading **r8/r26/r32 as embeddings**. Given no embedding model, I made them named-dimension score vectors.
- Treating r6 as a **mind map** whose nodes can be ideas, images and attributes.

Things I did **not** take from any system: the concept-graph construction details, the matching heuristics,
the SVG generation substitute, the layout and styling, and all prompts.
