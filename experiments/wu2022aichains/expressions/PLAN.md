# PLAN — System X

The design has 9 processes, no goal, no descriptions, no representation descriptions, no references, no images.
They form five independent modes of one app ("chain workbench"), plus a shared review chain:

| Mode (tab) | Processes |
| --- | --- |
| Peer review rewriting | 1, 2, 3, 4 (share `review_chain`) |
| Flashcards | 5 |
| Metaphors | 6 |
| Visualization debugging | 7 |
| Assisted text entry | 8, 9 (share `entered_text`) |

## Stack (empty repo → minimal)
- Backend: Node ≥18, built-in `http` only (no npm dependencies). `server.js`.
- Model provider: one function `callModel()` in `lib/model.js` that spawns `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from env. Swap provider by editing that one function.
- Frontend: static `public/index.html` + vanilla JS modules (no build step). Vega-Lite rendering via vega-embed CDN (falls back to raw JSON if offline).
- Persistence: in-memory on the client (state objects per tab, version history kept in memory). No database.
- Tests: `node --test` with the model function stubbed.

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| review_chain | graph `{nodes:[{id,op,label,prompt}],edges:[{from,to}]}` | the chain of LLM steps used for review rewriting; node prompts are the instructions each model step uses | lib/reviewChain.js, public/review.js |
| original_feedback | string | raw peer feedback text pasted by the user | public/review.js |
| problems | string[] | distinct problems the feedback identifies | lib/operations.js |
| suggestions | `{problem:int,text}`[] | concrete improvement suggestions per problem | lib/operations.js |
| friendly_review | string | friendly rewritten review | lib/operations.js |
| ideation_prompt | string | user-editable instruction for generating suggestions | public/review.js |
| prompted_suggestions | `{problem,text}`[] | suggestions generated under the ideation prompt | lib/operations.js |
| review_from_prompt | string | review composed from prompted suggestions | lib/operations.js |
| city | string | a city the learner will visit | public/flashcards.js |
| interaction_types | string[] | typical tourist interactions in that city | lib/operations.js |
| english_examples | `{type,text}`[] | an English phrase per interaction | lib/operations.js |
| french_examples | string[] | French translation aligned to english_examples | lib/operations.js |
| concept | string | concept to explain by metaphor | public/metaphors.js |
| traits | string[] | salient traits of the concept | lib/operations.js |
| metaphors | `{trait,text}`[] | metaphor per trait | lib/operations.js |
| vegalite_spec | JSON (formal) | Vega-Lite spec, validated as JSON object; v1 and v2 shown side-by-side | public/vis.js |
| visualization_constraints | string[] | design guidelines list (editable) | public/vis.js |
| visualization_description | string | NL description of what the spec draws | lib/operations.js |
| relevant_constraints | string[] | subset of constraints applicable to this chart (validated ⊆ constraints) | lib/operations.js |
| validation | string | evaluation of violations | lib/operations.js |
| entered_text | string | text typed by the user (shorthand or partial sentence) | public/textentry.js |
| shorthand_type | enum `abbreviation|acronym|keywords|initials|not_shorthand` | label, validated against set | lib/operations.js |
| expansion_options | string[] | candidate expansions | lib/operations.js |
| expanded_text | string | chosen expansion | public/textentry.js |
| phrase_type | enum `question|statement|request|greeting|exclamation|other` | label, validated | lib/operations.js |
| completions | string[] | candidate sentence completions | lib/operations.js |
| completed_sentence | string | chosen completion | public/textentry.js |

## Transformations

| Proc | Actor op | Function / component |
| --- | --- | --- |
| 1 | model extract → problems | `extractProblems` (lib/operations.js), POST /api/review/extract |
| 1 | model generate~ → suggestions | `generateSuggestions` |
| 1 | model compose~ → friendly_review | `composeReview` |
| 2 | human modify suggestions_1→2 | editable suggestion list (public/review.js) |
| 2 | model compose~ → friendly_review_2 | `composeReview` (same op, versioned output kept for comparison) |
| 3 | human modify ideation_prompt | ideation prompt textarea |
| 3 | model generate~ → prompted_suggestions | `generatePromptedSuggestions` |
| 3 | model compose~ → review_from_prompt | `composeReview` with prompted suggestions |
| 4 | human modify review_chain_1→2 | SVG node-link chain editor: click node, edit label/prompt, version history + revert |
| 5 | model generate~ → interaction_types | `generateInteractionTypes` |
| 5 | model generate~ → english_examples | `generateEnglishExamples` |
| 5 | model translate~ → french_examples | `translateToFrench` |
| 6 | model generate~ → traits | `generateTraits` |
| 6 | model generate~ → metaphors | `generateMetaphors` |
| 7 | model translate → description | `describeVisualization` |
| 7 | model extract → relevant_constraints | `extractRelevantConstraints` |
| 7 | model evaluate~ → validation | `evaluateVisualization` |
| 7 | model modify~ → vegalite_spec_2 | `fixVisualization` |
| 8 | model assign → shorthand_type | `classifyShorthand` |
| 8 | model expand~ → expansion_options | `expandShorthand` |
| 8 | human select → expanded_text | option buttons |
| 8 | human modify → entered_text (loop) | expanded text placed back in the editable field |
| 9 | model assign → phrase_type | `classifyPhrase` |
| 9 | model generate~ → completions | `generateCompletions` |
| 9 | human select → completed_sentence | option buttons |

## Open choices (defaults taken)
- Triggers: no descriptions, so each model step is a button; "Run all" runs the whole process in sequence. Every model step's output is shown before the next step, and you can rerun it.
- Review chain prompts: the review chain (graph) holds the prompt for each of the three review steps. Processes 1–3 read prompts from the current chain version, so process 4 changes how 1–3 behave.
- Images: none.
