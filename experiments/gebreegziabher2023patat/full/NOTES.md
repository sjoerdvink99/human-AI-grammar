# NOTES — decisions the design did not determine

The design fixed the processes, actors, representations and the triggers stated in the process
descriptions (retrain after every ten annotations or on demand; at most five patterns per code;
linear model over rule matches; agglomerative clustering over sentence embeddings, and so on).
Everything below was my choice.

## Stack and libraries
- **Stack**: Node 20 + Express backend (plain ESM JavaScript) and React + TypeScript + Vite frontend. One package, no database.
- **Persistence**: a single project kept in memory and written to `data/state.json` after each change. Loading a new dataset discards the old project, after a confirmation.
- **tool_2 (NLP)**: `wink-nlp` with `wink-eng-lite-web-model` for tokens, lemmas, POS tags and entities. Punctuation is dropped before matching. Character offsets come from re-locating each token in the source text.
- **Soft-match synonyms**: WordNet data from the `wordnet-db` package, read by my own small reader. I used it because the `natural` package failed to load under ESM. The default list is the words in the first three senses of each part of speech, plus the "similar to" links of the first two adjective senses, so that `rude` reaches `impolite`. The list is capped at 30 words.
- **tool_1 (synthesis)**: my own enumerative synthesizer, not a real program-synthesis engine. It enumerates 1–3 token windows and gapped pairs `A * B` from positive examples. Each token is abstracted to word, lemma, soft match, POS or entity. Candidates are pruned by support (at least 2 positives once a code has 4 or more), then scored by F1 and precision. Matches on unlabelled items count as 0.3 of a false positive, so that generic rules like `[food]` lose. There are small penalties for length and for abstract elements. Precision must be at least 0.5, and rules made only of stopwords are discarded. The top 30 candidates per code are kept.
- **tool_1 select**: pinned rules come first. Other rules are then added greedily while they cover at least one new positive example, up to 5. Pins can push the total above 5, and removed rules are never chosen.
- **Positive and negative examples**: negatives for a code are its explicit negative labels plus items coded positively with a different code. If a code has no negatives, the unlabelled items act as negatives with weight 0.2.
- **model_1**: my own L2-regularised logistic regression (batch gradient descent, 400 iterations), one per code. Its features are the binary matches of the code's prediction patterns. An item gets a recommendation when P ≥ 0.5, it has no annotation for that code yet, and at least one rule with a positive weight matches it.
- **model_2**: `@huggingface/transformers` running `Xenova/all-MiniLM-L6-v2` (q8) locally, with mean pooling and normalisation.
- **model_3**: the Claude Code CLI through `callLanguageModel()` in `server/models/provider.js`. This is the one swappable provider function.
- **tool_3**: my own average-linkage agglomerative clustering on cosine distance, cut at k clusters. The default k is round(√(n/2)) and the user can change it. Clusters are labelled with their 3 most frequent content lemmas.
- **Tests**: `node --test` covering the deterministic engines.

### Deviation from the instruction "every model step through the Claude CLI"
- I sent only **model_3** (the pre-trained language model) to the CLI.
- **model_1** has to be trained on the user's annotations, and **model_2** has to return numeric embeddings. Neither can sensibly be done by a chat model, so both run locally.
- If needed, all three model roles live under `server/models/` and could be rerouted.

## Model prompt (model_3, process 9)
- One prompt per batch of 50 items, with up to 3 batches running in parallel. The prompt contains:
  - the codebook (names and descriptions) as "the only allowed codes",
  - up to 40 recent positive annotations as few-shot examples, written as `[Code] text`,
  - the numbered items.
- The model must return a JSON object mapping each item number to a code name or `"none"`.
- Validation: the first JSON object is parsed, with one retry that adds "Return ONLY valid JSON". Any name outside the codebook becomes "none", which enforces the codebook constraint in code.
- The CLI is spawned with `CLAUDECODE` removed from the environment and the prompt sent on stdin. `.result` is read from `--output-format json`, with a 180 s timeout.

## Pattern language (formal medium)
- Elements are written `word`, `[lemma]`, `(soft)`, `$POS`, `#ENT` and `*` (a gap of 0–3 tokens), joined by `+`.
- In the UI each element type gets its own colour, as a form of syntax highlighting.

## Interaction and layout
- **Layout**: three columns.
  - Left: the codebook, with counts of positive and negative annotations and recommendations, an add-code form, and actions on the selected code.
  - Centre: an explore toolbar above a list of item cards.
  - Right: the patterns for the active code.
  - Top bar: dataset loading, model round and trigger, a "k/10 new annotations until retrain" counter, and "Retrain now".
- **Active code**: clicking a code makes it active. That drives the pattern panel, the ranking target, the quick "+ Code / −" buttons on each card, and the default code for evidence.
- **Annotations**: each card shows solid chips for positive codes and "not X" chips for negative ones. × clears an annotation. A "+ code…" menu adds any other code. Changing a label counts toward the retrain counter; clearing one does not.
- **Recommendations**: dashed chips with the probability and ✓ (accept, a positive annotation) and ✗ (reject, a negative annotation). Hovering lists the matching rules. Matched spans are underlined in the code's colour.
- **Evidence (process 4)**:
  - The user selects text in a card. A bar appears reading "Highlighted '…' as the reason this item [has] / [does not have] [code]".
  - A positive span restricts that example's rule enumeration to the span and gives span-derived rules a +0.15 bonus. Up to 8 of them are always kept among the candidates.
  - A negative span excludes any rule that fires inside it.
  - Constraints persist across later retrains. Evidence spans are drawn with a dashed outline, red-tinted when negative.
  - Submitting evidence also records or updates the annotation it explains. The design does not name this step; I added it so that the span has an example to constrain.
  - Evidence does not trigger a retrain by itself. The new candidates are shown with a "from your highlight" tag, and the user can pin them or retrain.
- **Curation (process 3)**: Pin, Unpin, Remove and Restore. Each action rebuilds the curated set from the current prediction set and retrains or re-assigns only that code. The set is not backfilled after a removal. Pins and removals persist into later automatic retrains.
- **Soft-match editing (process 5)**: clicking a `(soft)` element opens a synonym editor where words can be removed, added, taken from WordNet suggestions, or reset to WordNet. The edit applies globally to that anchor word, in every rule that uses it. Applying it shows the revised matches as a highlighted filter on the table. It does not retrain; the next round uses the edited synonyms.
- **Inspect (process 6)**: filters the table to the items the rule matches, highlighted in yellow, with a removable filter chip.
- **Codebook revision (process 7)**: modal dialogs for each operation.
  - Rename only changes the name, since annotations reference codes by id, so it does not retrain.
  - Merge moves annotations, evidence and removals to the target code and pins the source's rules there.
  - Split creates a new code and moves the checked rules to it: pinned for the new code, removed from the old one. A positive annotation of the old code moves when it matches a moved rule, and is copied to both codes when it also matches a rule that stays. Negative annotations are copied to both codes.
  - Delete drops the code's annotations, evidence and rules.
  - Every revision except rename keeps a snapshot of the earlier codebook, viewable in the left panel, and retrains the affected codes.
- **Grouping (processes 8–10)**: a segmented control with None, Meaning, Predicted code and Patterns. Groups are collapsible sections. Search, the "show" filter and ranking still apply inside groups. Groups are not recomputed automatically after new annotations; clicking the mode again regroups.
- **Pattern grouping**: items are grouped by the exact set of rules they satisfy. I used the selected prediction rules rather than all ~30 candidates per code, which would fragment the groups into unreadable signatures. This is a narrowing of the design's `candidate_patterns_1`.
- **Ranking (process 11)**: a menu with dataset order, most confident positive (P descending), most confident negative (P ascending) and least confident (|P − 0.5| ascending), for the active code. Each card shows a confidence bar.
- **Loading and errors**: one status bar with a spinner and labels for long steps (for example "first run downloads the embedding model"), and errors shown inline with a dismiss link.
- **Data formats**: a CSV upload uses a column named text, review, content, comment, response or body, or otherwise the column with the most text. A TXT upload means one item per line. Uploads are capped at 2,000 items.
- **Sample dataset**: 90 restaurant reviews that I wrote (`data/sample_reviews.csv`).
- **Styling**: a neutral light theme with system fonts and a Tableau-10 code palette.

## Did the design remind me of a published system?
- **Yes.** It strongly resembles **PaTAT** (Gebreegziabher et al., CHI 2023, "PaTAT: Human-AI Collaborative Qualitative Coding with Explainable Interactive Rule Synthesis"). PaTAT learns interpretable patterns from a user's thematic codes and uses them to recommend codes with explanations.
- The extra processes (codebook evolution, semantic, LLM and pattern grouping, confidence ranking, soft-match editing) look like a later extension of that line of work, but I do not know which specific follow-up paper they come from.
- **Choices influenced by that memory rather than by the design**:
  - The pattern notation: `[lemma]` brackets, `(soft)` parentheses for soft or synonym matches, `$POS` tags, entity tokens, `*` wildcards and `+` joining elements. It follows how I remember PaTAT displaying its rules. I did not reproduce its implementation.
  - Treating items coded with *other* themes as negative examples for a theme.
  - Showing each rule with its matched-item counts and its linear weight.
- **Choices that are mine, not PaTAT's as far as I recall**: WordNet-based soft matches (PaTAT, I believe, used word-embedding similarity), the scoring heuristics, the unlabelled-match penalty, the three-column layout, and every prompt.
