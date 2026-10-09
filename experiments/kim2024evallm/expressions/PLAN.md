# PLAN — System X

The design has no goal, descriptions, representation notes, references, or images, so everything below is inferred from the expressions.
**Inferred purpose:** a workbench for comparing **prompt templates** on a dataset of inputs. The user defines a task and evaluation criteria, a generator model produces outputs for each template, and an evaluator model scores those outputs against each criterion. The workbench then aggregates the scores into comparisons, lets the user validate and stress-test the evaluator, and keeps a history of sessions.

## Stack (empty repo → minimal stack, default taken)
- Backend: Node 20, built-in `node:http` with zero runtime dependencies. JSON API, plus a JSON file store at `data/store.json`.
- Frontend: a single-page app in vanilla ES modules, served statically from `public/`. Charts are hand-rolled SVG.
- Models: `server/model.js › callModel()` is the only provider function. It spawns `claude -p --output-format json --json-schema … --model …` with `CLAUDECODE` removed from the environment.
- Tests: `node --test` covering the deterministic tool functions.

## Representations

| id | type | contents | file |
|---|---|---|---|
| task | string | task description / instructions for the application being prompted | server/store.js, public/app.js |
| dataset_inputs* | `{id,text}[]` | uploaded input texts (CSV / JSONL / one-per-line) | server/store.js |
| input_embeddings* | `number[]` per input | semantic vector (model_3) | server/embed.js |
| input_clusters* | `int` per input | cluster label (k-means) | server/tools.js |
| sampled_inputs* | `{id,text}[]` | inputs chosen for the current run | store |
| criteria* | `{id,name,description}` | evaluation criteria | store |
| dictionary_criteria* | `{name,description,category}` | built-in criteria library | server/dictionary.js |
| selected_dictionary_criteria* | subset | dictionary picks before editing | UI state |
| review_prompts*, revision_suggestions* | `{criterionIds,type,suggestion:{name,description}[],reason}` | model review of criteria | server/processes.js |
| selected_revisions* | subset | UI state |
| prompt_templates* | `{id,name,text}` text with `{{input}}` and optional `{{task}}` | store |
| evaluation_settings | `{scale:5, generatorModel, evaluatorModel}` | store |
| generation_prompts* | `{templateId,inputId,prompt}` | tools.composeGenerationPrompts |
| outputs* | `{templateId,inputId,text,trial}` | run record |
| evaluation_prompts* | `{inputId,system,prompt}` one per input×trial (all templates × criteria) | tools.composeEvaluationPrompts |
| evaluations* | `{inputId,criterionId,trial,scores:{templateId:n},explanation,evidence:{templateId:string[]}}` | run record |
| comparisons* | `{inputId,criterionId,winner,margin}` | tools.compare |
| performance_overview* | `{criterionId,templateId,wins,ties,avg}` | tools.compare |
| selected_evaluation / evaluation_explanation / evaluation_scores / evidence_fragments / highlighted_outputs | details panel with highlighted spans | public/app.js |
| validation_samples*, ground_truth_judgments* | `{inputId,criterionId}` + winner label (templateId or "tie") | store.validation |
| validation_prompts*, validation_evaluations*, validation_accuracy* | as above | processes.runValidation |
| experiment_settings | `{templateIds,criterionIds,inputsPerCluster,trials}` | experiment record |
| experiment_inputs*/outputs*/evaluation_prompts*/evaluations*/comparisons*/performance*, test_retest_reliability* | experiment record |
| experiment_overview | SVG stacked win bars + reliability | public |
| alternative_evaluations*, inter_rater_comparisons*, inter_rater_reliability*, inter_rater_overview | model_4 (different model) re-evaluation; agreement % + Cohen's κ | processes.runInterRater |
| experiment_filter / filtered_experiment_samples* | click on chart segment → sample list | public |
| agreement_filter / filtered_agreement_samples* | click agree/disagree segment → list | public |
| evaluation_sessions*, evaluation_history, historical_item, historical_definition | snapshot per run; timeline chart; restore a template or criterion | store.sessions |
| uploaded_inputs*/uploaded_outputs* | CSV `input,<system1>,<system2>…` | processes.runUploaded |
| uploaded_evaluation_prompts*/evaluations*/comparisons*/performance* | as P1 | processes.runUploaded |

## Transformations (process order)

| P | actor op | function / component |
|---|---|---|
| 1 | human specify | Run tab: template editor + settings form |
| 1 | tool_1 compose | `tools.composeGenerationPrompts` |
| 1 | model_1 generate~ | `processes.generateOutputs` → `callModel(role:'generator')` |
| 1 | tool_1 compose | `tools.composeEvaluationPrompts` |
| 1 | model_2 evaluate~ | `processes.evaluateAll` → `callModel(role:'evaluator')` |
| 1 | tool_1 evaluate | `tools.compare` |
| 1 | human modify (loop) | "Edit templates & run again" |
| 2 | human select | Data tab checkboxes → sampled_inputs |
| 3 | model_3 translate | `embed.embedInputs` (callModel role:'embedder', semantic-axis vector) |
| 3 | tool_2 assign | `tools.kmeans` |
| 4 | tool_1 select | `tools.sampleByClusters` ("Sample diverse") |
| 5 | human specify | Criteria tab: add/edit form |
| 6 | human select / modify | Criteria dictionary modal: check items → edit → add |
| 7 | tool_1 compose / model_2 generate~ / human select / human modify | "Review criteria" → suggestion cards → pick → edit → apply |
| 8 | human select / tool extract / tool translate | click a cell → details panel with highlighted evidence |
| 9 | human select / human evaluate / compose / model_2 evaluate / tool evaluate | Validate tab |
| 10 | human specify … tool translate | Experiment tab |
| 11 | model_4 evaluate / tool evaluate / translate | "Check with second evaluator" |
| 12 | human select / tool select | click experiment chart segment |
| 13 | human select / tool select | click agreement chart segment |
| 14 | compose / translate / select / extract | History tab |
| 15 | compose / model_2 evaluate / tool evaluate | Upload tab |

## Open choices (defaults taken)
- Provider: Claude CLI. Generator = `sonnet`, evaluator = `sonnet`, second evaluator (model_4) = `haiku`, embedder = `haiku`.
- Persistence: a single JSON file.
- Layout: top tab bar. The task and criteria stay visible in a left sidebar everywhere.
- Scale: scores from 1 to 5 per output per criterion. Comparisons are derived from the scores.
