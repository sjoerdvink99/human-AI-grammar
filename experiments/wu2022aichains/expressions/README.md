# System X — chain workbench

![Screenshot of the rebuilt app](screenshot.webp)

A runnable implementation of `design.json`: five modes, each built from model steps chained together.

```bash
npm start          # http://localhost:3000  (PORT=… to change)
npm test           # unit + HTTP tests with the model stubbed
npm run check      # syntax check of all sources
```

Requirements: Node ≥ 18 and the `claude` CLI on `PATH`. The app has no npm dependencies. Every model step goes through
`callModel()` in `lib/model.js`, which runs `claude -p --output-format json --json-schema …` with
`CLAUDECODE` removed from the environment. To use another provider, replace that one function (or call `setModelProvider`).
Optional env: `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`.

## Design → code map

| Proc | Transformation | Code |
| --- | --- | --- |
| 1 | `[model extract]` review_chain + original_feedback → problems | `extractProblems` (lib/operations.js), `POST /api/review/extract`, `extract()` in public/review.js |
| 1 | `[model generate]~` → suggestions_1 | `generateSuggestions`, `/api/review/suggest` |
| 1 | `[model compose]~` → friendly_review_1 | `composeReview`, `/api/review/compose` |
| 2 | `[human modify]` suggestions_1 → suggestions_2 | editable suggestion list (`renderSuggestionGroups`, public/review.js) |
| 2 | `[model compose]~` → friendly_review_2 | "Recompose with my edits" → `composeReview`; all review versions are kept as cards |
| 3 | `[human modify]` ideation_prompt_1 → _2 | "Ideate with your own prompt" textarea |
| 3 | `[model generate]~` → prompted_suggestions | `generatePromptedSuggestions`, `/api/review/ideate` |
| 3 | `[model compose]~` → review_from_prompt | `composeReview` via "Compose review from these" |
| 4 | `[human modify]` review_chain_1 → review_chain_2 | SVG chain graph + step editor (`renderChain`, `saveChainVersion`), validated by `validateReviewChain` (lib/reviewChain.js); version picker to revert |
| 5 | `[model generate]~` city → interaction_types | `generateInteractionTypes` |
| 5 | `[model generate]~` → english_examples | `generateEnglishExamples` |
| 5 | `[model translate]~` → french_examples | `translateToFrench`; shown as flip cards (public/flashcards.js) |
| 6 | `[model generate]~` concept → traits | `generateTraits` |
| 6 | `[model generate]~` → metaphors | `generateMetaphors` (public/metaphors.js) |
| 7 | `[model translate]` spec → visualization_description | `describeVisualization` |
| 7 | `[model extract]` → relevant_constraints | `extractRelevantConstraints` (enforced subset of the given constraints) |
| 7 | `[model evaluate]~` → validation | `evaluateVisualization` |
| 7 | `[model modify]~` → vegalite_spec_2 | `fixVisualization` (output parsed and validated); before/after rendered with vega-embed (public/vis.js) |
| 8 | `[model assign]` → shorthand_type | `classifyShorthand` (enum enforced) |
| 8 | `[model expand]~` → expansion_options | `expandShorthand` |
| 8 | `[human select]` → expanded_text | option buttons (public/textentry.js) |
| 8 | `[human modify]` → entered_text (loop) | "Edit this text" puts the expansion back in the input |
| 9 | `[model assign]` → phrase_type | `classifyPhrase` (enum enforced) |
| 9 | `[model generate]~` → completions | `generateCompletions` (keeps only completions that continue the input) |
| 9 | `[human select]` → completed_sentence | option buttons |
