# NOTES — decisions the design did not determine

The design fixed the seven processes, their actors and operations, the representations and their
one-line descriptions. Everything below was my choice.

## Stack and libraries

- TypeScript throughout; React 18 + Vite for the UI; Express run with `tsx` for the API; vitest for tests.
- No UI, graph-layout or charting library: the constraint graph and the beam tree are hand-written SVG.
- No database. Examples and constraint-graph versions persist in the browser's `localStorage`; forecast rounds live in memory for the session.
- Deterministic tool steps (`compose`, `extract`, `select`, `execute`, `translate`) run in the browser from `shared/`; only model steps go to the server.

## Model provider and model roles

- One provider function, `callModel()` in `server/llm.ts`: spawns `claude -p --output-format json --json-schema <schema> --tools "" --no-session-persistence --model <alias>` with `CLAUDECODE` deleted from the environment and the prompt on stdin. Uses `structured_output` from the JSON result, falling back to parsing `result`.
- model_1 (described as an RNN decoder with attention) is played by Claude `sonnet`; model_2 (a neural CRF inference network) by Claude `haiku`. Separate prompts and model settings, overridable through `MODEL_1` / `MODEL_2`.
- model_1 does not decode token by token. It returns a list of phrases, each labelled with one control state (`{segments:[{text,state}]}`). Per-word states are derived by giving every word of a phrase the phrase's state.
- model_2 receives the record and the tokenised description (index: word) and must return exactly one state per word; the length and the state ids are validated, with one retry.
- Batch generation (forecasts, range forecasts) uses one model call for all records, then one retry call for the records whose output failed validation.

## Control states

- The design speaks of learned control states. With no trained model, I defined a fixed inventory of 12 numbered states (`shared/states.ts`): 8 tied to record fields (name, eatType, food, priceRange, customerRating, area, familyFriendly, near) and 4 function states (linking verb, conjunction, pronoun/restart, sentence end). They are shown as numbers with colours, and a legend gives each one's meaning.
- A state sequence is compared at the segment level: consecutive repeats of a state collapse into one segment.

## Dataset

- The design does not name a dataset. I bundled 60 synthetic restaurant records (name, eatType, food, priceRange, customerRating, area, familyFriendly, near), generated from a fixed seed, with some optional fields left empty. There is no upload.

## Constraint graph (data format and semantics)

- Graph format: `{nodes:[{id,state}], edges:[[from,to]]}` with special `START` and `END` nodes. Nodes are labelled by state (Glushkov automaton), so a sequence is allowed when there is a START→…→END path whose node states spell it.
- An empty graph means unconstrained.
- Regex syntax: state ids separated by spaces, `( ) | ? * +`. Regex → graph uses the Glushkov construction; graph → regex uses state elimination, then simplification (factoring shared prefixes and suffixes, `X X*` → `X+`, `X | ε` → `X?`).
- tool compose (`mergeSequence`) adds exactly the example's sequence to the language. It shares a prefix only through nodes that have a single predecessor, so no other sequences get added by accident. It does not share suffixes.
- Versions: every compose, regex apply and revert creates a new version; consecutive visual edits merge into one "visual edits" version. Clicking an earlier version reverts to it by creating a new version. The design's _1/_2/_3 become entries in this list.

## Beam tree (process 3, tool extract)

- No real beam search is available, so `extractBeamTree` builds the tree deterministically. The trunk is the generated phrases. Each position gets up to 3 alternative branches: other control states that have something to say for the record. Unused field states rank first, and branches that stay inside the current graph get a small bonus. The candidate first token comes from the field value or a stock word.
- Selecting a branch triggers model_1 immediately. The model must keep the prefix verbatim and continue with the chosen state. This generation runs **unconstrained**, so the alternative can fall outside the current graph and extend it. Prefix and branch-state compliance are validated.
- Branches that would leave the current graph are drawn dashed.

## Forecast (process 5) and range forecast (process 6)

- Sample size defaults to 6 (max 20). The "reuse previous sample" option, on by default, keeps the same records across rounds so the rounds can be compared. Earlier rounds can be reopened by number; each records the graph version and regex it used.
- The loop's stop condition is the user's judgement; nothing stops it automatically.
- Range forecast: field ranges are value checkboxes per categorical field. All fields in the dataset are categorical, so there are no numeric sliders. Inputs are the cartesian product over the chosen values, with the other fields taken from the selected record (or record 1). If there are more than 12 combinations, 12 evenly spaced ones are used.
- Every output is labelled "satisfies constraints" / "(after retry)" or shows its violation.

## Export (process 7)

- Target language: Python. The exported module embeds the state inventory, the regex, the graph JSON, the same prompt the app uses, and a `generate(record)` function. That function calls the Anthropic Python SDK (`claude-sonnet-5-5`), parses the JSON, and checks the collapsed state sequence with a compiled Python regex (state n → letter `chr(65+n)`), retrying up to 3 times.
- Code is shown with simple custom syntax highlighting and offered as a download and a copy.

## Layout, styling and interaction

- Three columns: dataset table on the left (with a collapsible state legend), tabbed work area in the centre (1–3 Inspect & examples, 5 Forecast, 6 Range forecast, 7 Export), constraint-graph editor always visible on the right. Process 4 is the right column, not a tab.
- Selecting a row starts free generation at once, because the design's trigger is "user selects a record".
- Text with states: each phrase is tinted with its state colour, underlined, and has the state id as a subscript. State sequences appear as coloured numbered chips.
- Graph editor: click a node to select it, then change its state, delete it, or tick checkboxes for its successors. Click an edge to remove it. Add nodes from a state dropdown. The layered layout comes from BFS depth from START. Back edges arc above the graph and self-loops are drawn as loops.
- Muted light theme with a single blue accent and the Tableau-10-like palette for states.
- Error and loading states are inline text. "Regenerate" is available for free generation and for branches.

## Prompts

In `shared/prompts.ts`:
- model_1 gets the role statement, the state legend, the rule that the phrases concatenate to the description, and the rule to use only facts in the record. When constrained, it also gets the regex and up to 40 enumerated allowed sequences. When continuing a branch, it gets the fixed prefix and the required next state.
- model_2 gets the role statement, the state legend, the record, and the indexed words.
- A retry appends the validation issues as feedback.

## Testing and verification

- Unit tests cover the regex↔graph round trip, acceptance, merge, editing, the tools, the export regex, and a server-side render of every panel.
- A Playwright click-through against the running app with real CLI calls covered all seven processes. Screenshots are in `docs/screenshots/`.

## Did the design remind me of a published system?

Yes. The design closely matches **GenNI** (Strobelt, Kinley, Henderson, Gehrmann, Rush, Pfister et al., "GenNI: Human-AI Collaboration for Data-Backed Text Generation", IEEE VIS 2021 / TVCG 2022). GenNI is built on a hidden semi-Markov / neural template generation model (Wiseman et al. 2018) with an RNN decoder and a CRF-style inference network, uses the E2E restaurant dataset, and lets users build constraint graphs, forecast, and export. I did not look the system up. The following choices came from my memory of it rather than from the design:

- The **restaurant domain and its field names** (name, eatType, food, priceRange, customerRating, area, familyFriendly, near) and the venue names. These come from the E2E NLG dataset GenNI used. The design only says "a table of structured records".
- Treating control states as **numbered states** shown as **coloured, numbered chips** over text spans. The design only says "control states".
- Modelling the constraint graph as **regular expressions over state ids**, where each node is a state and paths START→END are the allowed sequences. The design does mention a "textual regular-expression editor", "alternatives, optional states, and repetitions". Its states-as-nodes form and phrase-level segments come from my recollection of neural templates.
- The general three-part layout of data table, text with state annotations, and graph editor, and calling process 5 "forecast" over sampled records with rounds you can compare. The second part is partly in the design.
- Exporting to **Python** code. I recall GenNI exporting a model plus constraints usable from Python. The design says only "exports code".

My own choices, not taken from GenNI, include: the specific 12-state inventory with fixed semantic hints (GenNI's states were learned and unlabelled), the deterministic beam-tree surrogate, the phrase-segmentation prompting approach, the Glushkov/state-elimination round trip, the coalesced version history, and all styling.
