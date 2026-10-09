# NOTES — decisions the design did not determine

The design (`design.json`) fixes the six processes, their representations and actors. Everything below was my choice.

## Stack and infrastructure

| Topic | Decision |
| --- | --- |
| Stack | Node 20 + Express + TypeScript (run with `tsx`) for the backend; React 18 + Vite + TypeScript for the client; D3 only for zoom, polygon hulls and lasso hit-testing. No other runtime libraries. |
| Model provider | Locally installed Claude Code CLI, behind the single function `callModel()` (`server/model/provider.ts`): `claude -p --output-format json --json-schema <schema> --system-prompt <…> --tools "" --no-session-persistence`, started with `CLAUDECODE` removed from the environment and `cwd` set to the OS temp dir so no project instructions are loaded. The prompt goes in on stdin. `structured_output` is used, with a loose JSON parse of `result` as backup. |
| Output validation | Every model output passes through a validator that enforces the representation (see below). If validation fails, the call is retried once and the model is told why the first answer was rejected. If the CLI is missing or fails, a deterministic fallback runs and is logged (`modelLog`). The toolbar shows a warning when the topic model ran in fallback mode. |
| Determinism | The design calls model_2 a *deterministic* hierarchical topic model, but an LLM is not deterministic. Validated responses are therefore cached by a hash of the full input (`data/model_cache/`), so an unchanged corpus and unchanged weights always give the same topic hierarchy. All tools are deterministic (seeded RNG for k-means and randomized SVD). |
| Persistence | One single-user workspace in server memory, saved to `data/workspace.json` after every change and restored on startup. Embeddings are recomputed on load rather than stored. |
| Concurrency | One long computation at a time. A progress stage string is polled by the client every 600 ms and shown in a modal spinner. |
| Tests | Vitest unit tests for tools, edits, projection determinism, the recommender and model-output repair (`tests/tools.test.ts`). I checked the UI by hand with a throwaway Playwright script (screenshots are in `docs/screenshots/`). |

## Data and algorithms (the tools)

| Representation / step | Decision |
| --- | --- |
| documents | A bundled, original 120-document sample corpus (`data/sample_corpus.json`) of short news briefs on 12 themes, a quarter of them mixing two themes. A subagent wrote it for this project. Users can upload `.txt` files (one per document, or blank-line-separated paragraphs in a single file), a `.json` array of `{title, text}`, or a `.csv` with a `text` (and optional `title`) column. |
| tool_1 preprocessing | Regex tokenizer, a large English stop-word list plus generic news verbs ("urged", "warned", "helping"…), and light plural normalisation with an irregular-word table. No lemmatiser, no bigrams. |
| corpus_keywords | Top 400 terms by summed sublinear TF-IDF; df ≥ 2 and df ≤ 50% of documents. |
| word_embeddings | "Pretrained vectors" are not available offline, so a GloVe/word2vec text file is used if `EMBEDDINGS_PATH` is set. Otherwise 48-d vectors are trained on the corpus: window-5 co-occurrence plus light document co-occurrence, PPMI with α = 0.75 context smoothing, and a randomized truncated eigendecomposition. |
| model_1 extract | The LLM gets the top 250 keywords and 40 sample documents, and returns `{concepts:[{name, seeds[3-6]}]}`. The validator keeps only seeds in the keyword list, makes them unique across concepts, requires ≥ 2 per concept, and normalises plurals. Fallback: k-means over keyword embeddings. Number of concepts: a user slider, default 8, range 3–14. |
| tool_2 expand | Each corpus keyword joins the concept whose seed centroid it is most similar to (cosine ≥ 0.30, margin ≥ 0.02 over the runner-up), capped at 22 expansion words per concept. Each word belongs to one concept only. |
| human modify (process 1) | A review dialog with one card per concept: rename, remove word chips, add words (autocomplete from corpus keywords), add or delete concepts. Seeds are shown in bold. Words not in the corpus are dropped on the server. |
| descriptor_scores | Normalised summed TF-IDF, lightly boosted by burstiness (occurrences per containing document), square-rooted into [0,1]. It sets font size on the canvas, concept naming, weights and the "weak word" rule. |
| Canvas vocabulary | All concept words, plus the top unassigned corpus keywords up to about 320 words in total (at least 60 unassigned). Unassigned words are shown grey and italic so they can be pulled into concepts. |
| tool_3 translate | A concept-anchored projection. Top-level concept centroids are placed by classical MDS on cosine distance, stretched 1.45× horizontally and pushed apart to a minimum separation. Sub-concepts orbit their parent anchor. Each word sits at its concept anchor plus a local PCA offset (90%), pulled toward semantically similar concepts by a softmax over centroid similarities (10%). Unassigned words sit at the softmax mix of all anchors. A light collision pass follows. In process 1 the projection runs on the flat concept_vectors, before the hierarchy exists, matching the order in the design. |
| tool_4 assign | Each concept becomes a top-level node. A concept with ≥ 12 words is split by 2-means into two sub-concepts, but only if the split raises cohesion by ≥ 0.06 and each part has ≥ 4 words. A sub-concept is named after its most central, most descriptive word. |
| concept_hierarchy format | A flat list of `{id, name, parentId, words[], color}`. Every word is in at most one node. Colours come from a fixed 16-colour palette for top-level concepts, with tints for descendants. |
| Edit semantics (edit_action) | The design lists promote, demote, reassign, split and merge "such as". I defined them on the selected words: **reassign** moves the words to a chosen concept. **split** makes a new sibling concept from the words. **merge** merges every concept touched by the selection into the largest one; selected unassigned words join it. **promote** moves a whole selected sub-concept up one level, or turns a subset into a new concept one level up. **demote** places the concept under a chosen concept, or turns a subset into a sub-concept of its current concept. I added **remove** (unassign the words) because the guided tour needs it and it is still an edit_action. Empty concepts are pruned. Invalid edits (cycles, promoting a top-level concept) return a 400 error with a message. |
| weighted_keywords | Concept words get 0.35 + 0.65 × (½ descriptiveness + ½ fit to their concept centroid). Unassigned keywords get 0.15 × descriptiveness. Each weight carries the word's top-level concept id. |
| model_2 train | The LLM receives the keyword weights grouped by concept name, and up to 300 documents (id, title, first 450 characters). It returns `{topics:[{id,label,parent,keywords}], assignments:[{doc,topic}]}`, with 4–10 top-level topics, ≤ 4 sub-topics each and depth ≤ 2. The validator keeps only keywords that occur in the corpus, fixes bad parents, flattens depth > 2, moves documents assigned to an inner topic down to the best child, and assigns missing documents by weighted keyword overlap. It rejects the output if more than half the documents are unassigned, and prunes empty topics. Fallback: one topic per concept and one sub-topic per sub-concept, with documents assigned by weighted overlap. |
| tool_4 select / extract | A topic's documents include those of its sub-topics. Document keywords are the top 10 TF-IDF terms of the document. |
| tool_5 evaluate | Concept cohesion (mean cosine to centroid), size and mean descriptiveness. Word fit (similarity to its own concept minus the best unrelated concept). Topic coherence (mean NPMI of the top-6 keyword pairs over document co-occurrence). Topic concept-purity (share of keywords from the dominant concept). |
| tool_5 assign (rules) | (1) **Reassign** words closer to another concept by more than 0.04, bundled per source and target, at most 6 words. (2) **Remove** words with descriptiveness below 0.22 and fit below 0.35. (3) **Merge** sibling top-level concepts whose centroid similarity exceeds mean + 1.8 sd, or mean + 1 sd when some topic mixes both concepts' words, with a floor of 0.45. Sub-concept siblings need similarity above 0.82. (4) **Demote** (split off a sub-concept) for concepts with ≥ 10 words whose cohesion is low, using a 2-means partition. (5) Place **tiny** concepts (< 3 words) under the most similar concept. Recommendations are ranked by a severity score. |
| tool_5 select | The highest-ranked recommendation not skipped in the current tour. target_region is the bounding box of the affected words plus the target concept's words, padded by 0.05. |
| Tour loop | After each accept or skip, quality is re-evaluated and recommendations are recomputed. Skipped suggestions stay hidden until a new tour starts. Manual edits during a tour also refresh the suggestion. The tour ends when the user clicks Stop, or reports that nothing is left. |

## Layout, styling and interaction

- Layout: a toolbar on top (corpus summary, *Start guided tour*, *Update projection*, *Update TM*, *New corpus…*). Below it are two panels: the concept view on the left (about 62% of the width) and the topic view on the right. The design's "layered visual workspace" became this two-panel layout with overlays: a hierarchy outline, a selection bar, a context menu and the tour card.
- Concept view: SVG text labels in their concept's colour, sized by descriptiveness. Convex hulls with a light fill mark concepts; sub-concepts have dashed hulls. Concept names are shown in uppercase above each hull. Zoom with the wheel and pan by dragging. Zooming is semantic: labels keep their screen size and are decluttered again at each zoom level in screen space (`web/src/layout.ts`). Words animate to their new positions only after *Update projection*.
- Selection: click selects one word; shift-, ctrl- or cmd-click toggles; shift-drag draws a lasso that adds to the selection; clicking a concept label or an outline row selects all its words; clicking the background clears. A dark selection bar shows the count and an *Actions…* button.
- Context menu: right-click on a word, on the selection or on an outline row. Reassign and Demote open a submenu of concepts, indented by hierarchy level. Menu items are disabled when the action makes no sense.
- Topic view: an indented topic tree. Each row shows the label, a document-count bar and keyword chips coloured by the concept each keyword belongs to (this is how topics are compared with concepts). Below the tree are the document list and the document reader, with keywords highlighted in their concept colour. The selected document's keywords are ringed in green on the concept canvas, and the selected topic's keywords are shown in bold there.
- Guided tour: a floating card at the top right with the action badge, title, reason, a priority bar, Accept / Skip / Stop, and a collapsible "Monitored quality" panel (concept cohesion bars and topic NPMI bars). The canvas zooms to the target region, which is outlined with a pulsing dashed orange rectangle, and the affected words get an orange halo.
- Staleness: an orange dot on *Update projection* or *Update TM*, and a note in the topic-view header, mark that the concepts changed after the last projection or training.
- Visual style: a light neutral theme, system font, and a categorical palette loosely based on Tableau 10 with extra colours.

## Model prompts

- **model_1 (seed extraction)** — system: *"You act as a topic model used as a seed-word extraction heuristic… only ever use words from the provided keyword list…"*. The user prompt contains the keyword list, sample documents, and the task: K concepts, 3–6 seeds each, verbatim keywords, no shared words, prefer specific words.
- **model_2 (topic model)** — system: *"You act as a deterministic, keyword-weighted hierarchical topic model… higher-weighted keywords must dominate… keywords grouped in the same analyst concept should tend to appear in the same topic…"*. The user prompt contains the weights grouped by concept, the documents, and the structure constraints, including "labels describe content only; never mention weights or priorities".
- Both prompts use JSON schemas (see `SCHEMA` in each file).

## Design gaps and deviations I am aware of

- The design does not say where the corpus comes from or whether word embeddings are truly pretrained. I chose a bundled sample and corpus-trained vectors, with an optional pretrained file.
- `remove` is an extra edit_action value; it adds no new step.
- No undo or version history: concept_hierarchy keeps version `_1` throughout processes 3 and 4, and no step compares versions.
- model_1 sees only keywords and a document sample, and does not use the embeddings, even though they are present in its state.

## Did the design remind me of a published system?

Yes. Together the design's actors and processes closely match **"Semantic Concept Spaces: Guided Topic Model Refinement using Word-Embedding Projections"** (El-Assady, Kehlbeck, Collins, Keim, Deussen; IEEE VAST 2019 / TVCG 2020). The elements that match are: an LDA-style topic model used only to extract seed words, concepts expanded with word embeddings, a projection of words anchored on concepts, a deterministic hierarchical topic model (I recall it as IHTM, from the same group), a guided "tour" of recommended refinements, and separate "update projection" and "update TM" buttons. The concept expansion step also resembles **ConceptVector** (Park et al., VAST 2017). I did not look either system up.

Choices that came from that memory rather than from the design:

- Showing unassigned corpus keywords as grey background words between the concepts, so they can be pulled into concepts. My memory is that the original's canvas shows the whole vocabulary space, not only concept words.
- Drawing concepts as coloured regions (hulls) on the word canvas, with sub-concepts as nested regions.
- Naming the recommender's actions as the same edit operations the user can perform, and zooming the canvas to the affected area during the tour.
- Expecting the steering to work through keyword weights fed into a deterministic hierarchical topic model, and labelling the topic model "IHTM-like" in my head. However, the design's own description already says this.

Choices that do **not** follow the original, as far as I remember it:

- An LLM stands in for both the seed-word topic model and the deterministic hierarchical topic model, as the experiment required.
- The quality measures, the rule thresholds, the projection algorithm (MDS anchors plus local PCA plus a softmax pull), the corpus-trained PPMI embeddings, and the two-panel layout are my own inventions and are not taken from the paper.
