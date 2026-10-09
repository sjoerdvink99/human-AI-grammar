# NOTES — decisions the design did not determine

The design gives only the six expressions: no goal, no description (system or process), no
representation descriptions, no references, no images. Everything below is my choice.

## Interpretation
- **What the system is**: I read the processes as concept-guided hierarchical topic modeling. An
  LLM proposes concepts from corpus keywords, embeddings expand them, a human refines them, the
  concepts become a hierarchy, and that hierarchy seeds a topic model. Concepts appear as a word map
  (`concept_view`) and topics as a hierarchy (`topic_view`).
- **How processes connect**: P1 is a wizard ("1 · Build concepts"). P2–P6 are all available at the
  same time in one workspace ("2 · Explore & refine"), because the connection list lets any of
  them follow any other.
- **Triggers** (no process descriptions were given): P1 runs one step per button press. P2 starts
  when a topic is clicked. P3 starts from a selection. P4 runs when you click "Get recommendations".
  After each Accept or Reject it evaluates again and selects the next recommendation; the loop
  stops when nothing is left or the panel is hidden. P5 runs when the projection menu changes.
  P6 runs from the retrain buttons. Edits made in P3 and P4 never retrain the topic model on
  their own; instead a banner says "Concepts changed since the topics were trained". The design
  routes topic updates through P6 only.
- **model_2 train is not an LLM call.** The brief said to run every model step through the Claude
  CLI. `model_2 train` is a *trained* model that produces a topic hierarchy over the whole corpus.
  A trained learned component is exactly what `[model …]` means in the grammar, and an LLM cannot
  "train" in that sense. So I implemented it as a locally fitted, seed-guided NMF (numpy, no
  generative `~`, matching the design). The only LLM step is `model_1 extract`. It goes through
  the single swappable `call_model()` in `backend/app/llm.py`. **This is the main deviation from
  the brief, and I made it on purpose.**
- `tool_4 translate` (rendering the views) runs in the frontend as D3/DOM code. The backend
  returns view data (positions, trees), not images.
- `tool_1`…`tool_5`: these are deterministic Python functions. Functions with the same tool
  number stay in the same module where that made sense (tool_4 → `hierarchy.py` plus view code;
  tool_5 → `quality.py`).

## Representation contents (none were described)
| Identifier | Chosen content |
| --- | --- |
| documents | 20 Newsgroups train split, 8 categories (graphics, autos, hockey, med, space, christian, guns, forsale), headers/footers/quotes removed, docs < 25 words dropped, ≤2000 docs. Or upload .txt (blank-line or line separated), .csv (`text` column), .json (array of strings / `{text}`) |
| word_embeddings | GloVe wiki-gigaword 50d (downloaded once from the gensim-data release), restricted to the corpus vocabulary; fallback PPMI-SVD on the corpus when offline. Vocabulary: CountVectorizer, English stop words, alphabetic tokens ≥3 chars, min_df 5 (3 for <500 docs), max_df 0.4, ≤6000 terms, words without an embedding dropped |
| corpus_keywords | top 200 terms by summed sublinear TF-IDF (shown as a sized keyword cloud) |
| seed_concepts | `{name, description, seed_words[3–6]}`; default 8 concepts (2–15 configurable) |
| concept_vectors | per concept: centroid of its words' embeddings (kept server-side), and words with cosine to the centroid (shown as bars, not raw vectors) |
| descriptor_scores | `relevance × (0.5 + 0.5 × salience)`: relevance = cosine to the concept centroid, salience = log TF-IDF mass scaled to [0,1]. Shown as point size on the map |
| word_positions | 2D positions, normalised to [0,1], for all concept words plus up to 80 top corpus keywords that are in no concept (grey "context" words) |
| concept_hierarchy | root → concepts → (sub-concepts) → words. Each word belongs to exactly one concept. Concepts whose centroids have cosine ≥ 0.8 are grouped under an automatically created parent named "A & B" |
| weighted_keywords | per concept node with words: word → descriptor score / max in the concept (floor 0.05) |
| topic_hierarchy | mirrors the concept hierarchy: one guided topic per concept node with words, parents aggregate their children, plus 2 unguided "Other: …" topics. Each node has top words, document count and share |
| topic_documents | documents whose dominant topic lies in the selected subtree, ranked by topic weight (top 40) |
| document_keywords | the document's top 12 TF-IDF terms. The reader also highlights topic top words (underlined) and concept words (tinted by concept colour) |
| edit_action | `assign` (move to concept), `remove`, `new_concept`, `new_subconcept` |
| quality_scores | per concept: coherence (mean pairwise cosine of its words), distinctiveness (1 − max centroid cosine to other concepts), topic alignment (overlap of concept words with its topic's top 10), document share |
| recommendations | records `{id, type, concepts, words, reason, priority}`. Types: merge (centroid cosine ≥ 0.8), split (coherence < 0.5 and ≥ 6 words; 2-means), move_word (word closer to another concept), remove_word (similarity < 0.6, or ambiguous within 0.05 of another concept), remove_concept (< 1% of docs with low alignment), add_word (a guided topic's top word close to the concept, cosine ≥ 0.55, but not in any concept) |
| recommendation + target_region | highest-priority recommendation that has not been rejected. The region is the padded bounding box of the words involved, drawn as a dashed orange box on the map |
| accepted_action | `accept` / `reject`. Rejections are remembered by recommendation id for the whole session |
| projection_update | `tsne` (default, cosine), `pca`, `mds` (cosine distances), `concept_lda` (supervised, separates concepts) |
| topic_update | `sync` (retrain from current concepts), `strengthen` / `loosen` (guidance ±0.15, range 0–0.9, default 0.4) |

## Topic model (model_2)
- Seed-guided NMF on L2-normalised sublinear TF-IDF, with Lee–Seung multiplicative updates, 120
  iterations and seed 0. Topic rows are kept on the simplex. After each iteration every guided
  topic is pulled toward its normalised seed weights (per-iteration pull = 0.05 × guidance). Seed
  words are damped in other concepts' topics and in the free topics. Documents are assigned to
  the argmax of scale-corrected, row-normalised document–topic weights.
- The first version (strong pull, raw W argmax) sent almost every document to a background topic.
  I re-tuned it until the topics followed the concepts. Stronger guidance now visibly shifts
  documents.
- Every trained version keeps its per-topic document counts. The topic view shows +/− deltas
  against the previous version, so the user can compare `topic_hierarchy_1` with `_2`.

## Model prompt (model_1 extract)
- One prompt (`pipeline.SEED_PROMPT`) built only from the state at that point: the corpus keywords
  plus 8 fixed-seed sample document snippets (≤280 chars), since `documents_1` is in the state. It
  asks for N concepts with name, description and 3–6 seed words copied from the keyword list. It
  asks for specific words, not generic ones, and for JSON only.
- Validation: seed words are lowercased and must be in the vocabulary, with keywords preferred.
  A word may not repeat across concepts. A concept needs ≥ 2 valid seeds, and there are at most
  15 concepts. If nothing usable comes back, the user sees an error and can retry.
- CLI call: `claude -p <prompt> --output-format json`, run from an empty temp directory with
  `CLAUDECODE` unset and a 300 s timeout. The code parses the `result` field and extracts JSON
  even from fenced output. `CLAUDE_MODEL` overrides the model and `LLM_PROVIDER` selects the provider.

## Expansion (tool_2 expand)
- Each concept gets up to 10 nearest vocabulary words (configurable 0–40) to its seed centroid,
  with cosine ≥ 0.55 and df ≥ max(3, 0.2% of docs). A candidate goes only to the concept it is
  most similar to, so concepts stay disjoint.
- "Expand again" throws away manual edits. The button label says so.

## Interaction and layout
- Stack: FastAPI + numpy/scipy/scikit-learn backend, Vite + TypeScript + D3 frontend with no UI
  framework, and a tiny pub/sub store whose fields are named after the representations.
- State: one in-memory session per server, single user, no persistence beyond the process.
  Reloading the page resumes the workspace. P3/P4 edits keep up to 50 earlier hierarchy versions
  for Undo. These are the loop's earlier rounds.
- Workspace layout has three columns. Left: concept hierarchy outline, selected words with edit
  actions, recommendations and a quality table with mini bars. Centre: concept map. Right:
  topic hierarchy with share bars, then the document list and reader.
- Concept map details:
  - colour per concept (Tableau10 + Set2 + Dark2)
  - point radius from the descriptor score
  - light convex hulls with concept names at the centroid
  - grey context words, with an optional checkbox to show their labels
  - selection by rectangle brush (shift adds) or by click (shift toggles); clicking a concept in
    the outline selects its words
  - after a projection change, points move in a 900 ms animated transition
- Concept editor (P1 human modify): cards with an editable name, a delete button, word rows with
  similarity bars (seeds in bold), remove buttons, an "add word" field with vocabulary
  autocomplete, and "+ Add concept". Similarities refresh live, 300 ms after each edit.
- Merge names the result "A / B". Split names the new concept "A: firstword". A new concept made
  from a selection uses the typed name, or the first word if none is given. Empty concepts are
  pruned. A grouping node left with one child collapses into that child.
- Visual style: neutral light theme, system font, blue accent, and a busy spinner in the header
  for every backend call. Model and topic-model steps show a descriptive banner while they run.

## Libraries
numpy, scipy, scikit-learn (CountVectorizer/TF-IDF, PCA, TSNE, MDS, LDA, KMeans, 20 Newsgroups
loader), FastAPI + uvicorn, pytest/httpx. Frontend: d3 v7, Vite 6, TypeScript.

## Verification done
- `pytest` walks P1–P6 against the API with the model stubbed.
- `tsc --noEmit` and `vite build` pass.
- Headless Chromium (Playwright, scratch directory) drove the real UI with no page errors:
  - P1 through the wizard with the real Claude CLI (a seed call took about 7 s), including
    removing and adding words
  - P2: topic → document → keywords and highlighted text
  - P3: brushed a selection, then "New concept"
  - P4: Get recommendations → merge highlighted → Accept → next recommendation
  - P5: switched to PCA
  - P6: retrain, showing +/− document deltas
- All 29 transformations are reachable in the running app.

## Did the design remind me of a published system?
Not of one specific system I can name with confidence. The combination reminded me of the
interactive / human-in-the-loop topic modeling literature in visual analytics:
- **UTOPIAN** (Choo et al., 2013): semi-supervised NMF topic modeling that users steer.
- Keyword- or anchor-seeded topic models: **Seeded/Guided LDA**, **Anchored CorEx**.
- Topic-model refinement studies by **Lee et al. 2017** and **Smith et al. 2018**, which define a
  vocabulary of user refinement operations.
- More recent work that uses LLMs to propose concepts or seed words before topic modeling.

These choices come from that background knowledge rather than from the design:
- **Seed-guided NMF** as `model_2` (UTOPIAN-style semi-supervised NMF), and a single
  **guidance-strength knob** (like the anchor strength in Anchored CorEx) behind the
  "stronger/weaker guidance" values of `topic_update`.
- **The recommendation types** (add word, remove word, move word, merge, split, remove
  concept) borrow the refinement-operation vocabulary of the topic-refinement literature (Smith et
  al. / Lee et al.). The design only says `recommendations: instruction record`.
- **Quality metrics** (embedding coherence, distinctiveness): standard topic-quality ideas,
  not stated in the design.
- **The word map with concept hulls and brushing**: a common visual-analytics idiom. The design
  only says `concept_view: visual` and `word_positions: spatial`.
- **20 Newsgroups and GloVe**: the conventional benchmark corpus and embeddings for this kind
  of system.
