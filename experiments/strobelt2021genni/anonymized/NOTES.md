# NOTES — decisions the design did not determine

The design contained only seven process expressions with opaque identifiers
(`r1`…`r21`). Name, goal, description, process names and descriptions,
representation descriptions, references and images were all empty. So everything
about *what the system is for* had to be inferred from the structure alone.

## Overall interpretation

- **Domain.** A rubric-guided LLM data-labeling workbench. I picked it because of the
  recurring pattern `record → [model_1 generate]~ → language + label categorical`
  (a rationale plus a label for a record), applied to rows of a table (`r1 tabular`),
  plus a graph `r8` that is composed from human-chosen categories, refined, edited,
  applied to batches, test-run, and translated to code.
- **r1** = uploaded CSV dataset; **r2/r14/r18** = rows as records; **r3/r15/r19** =
  rationale; **r4/r16/r20** = label from a fixed label set.
- **r5** = a criterion the user writes about the example; **r6** = the label model_2
  thinks that criterion implies; **r7** = the label the user confirms.
- **r8** = the rubric, a forest of `{criterion → label}` rules where children refine
  their parent. I chose a tree over a general graph because every composition step
  either adds a rule or adds a refinement under a selected rule.
- **r9** = the part of the rubric bearing on the current example; **r10** = the rule
  the user selects to refine; **r11/r12** = model_1's proposed refining rule and its
  label; **r13** = the label the user picks for it.
- **r17** = test configuration `{source, size, seed}`; **r21** = Python module.
- **model_1** = the "labeler" role (sonnet); it also proposes refinements in P3,
  because the design puts that step on `model_1`. **model_2** = a separate
  criterion classifier (haiku) with its own prompt.

## Process-level choices

- **P1 has no rubric in the prompt.** The design's state before P1's model step is
  `r1 + r2` only, so the labeler sees the label set, up to 6 confirmed rows from r1
  as examples, and the item. This makes P1 the labeler's unaided opinion.
- **P1 → P2 → P3 share one screen** ("Build from examples"). They all start from the
  same selected example (r2), and P3 needs r3/r4 from P1.
- **P2 requires the model_2 step.** "Add rule" stays disabled until model_2 has assigned
  a label to the current wording. Changing the text invalidates the suggestion.
  The suggested label is preselected, and the user can pick another.
- **P3 `[tool extract]`** is deterministic: keep rules whose label equals r4, rules the
  labeler listed as matching, or rules whose criterion shares ≥2 content words with
  the example text plus rationale. Each kept rule keeps its ancestors. Because P1 has
  no rubric, the matched-ids signal is usually empty there.
- **P3 refinements** go in as children of the selected rule. r11 is shown read-only,
  because the design has no human modify on it. The user can regenerate it, and can
  edit it afterwards in P4.
- **P4** edits the rubric directly: double-click or ✎ to edit, ＋ to add a refinement,
  ↑↓ to reorder, ✕ to delete, "+ Rule" to add a top-level rule. Every change creates a
  new version. "History" restores an earlier version by saving it as a new version.
- **P5 `[tool select]`** = the next N rows (default 5) that have no confirmed label.
  The labeler gets the rubric plus confirmed rows (r1). The human corrects labels
  with chips; the model label is preselected and marked ✦. "Confirm labels into
  dataset" writes them to `Row.gold`, which is how the loop returns to `r1 + r8_3`.
  "Label next batch" repeats the loop. Earlier rounds are kept with the rubric version
  and how many labels were kept, and a list of corrections.
- **P6** = a seeded random sample from confirmed, unconfirmed, or all rows. The labeler
  sees only the rubric and the item. Agreement with confirmed labels is shown, and
  mismatches are tinted. That comparison is display only, not a design step. Earlier
  runs are kept so rubric versions can be compared.
- **P7** = a Python module with `LABELS`, nested `RUBRIC`, `build_prompt()`, and
  `classify()` using the Anthropic SDK. It has a small built-in syntax highlighter,
  plus copy and download.

## Data formats

- CSV is parsed with papaparse (header row required). On load the user picks the text
  column, an optional existing-labels column (it becomes confirmed labels), and the
  label set. The label set is pre-filled from that column, or from the sample.
- Row ids are `row1…rowN`. Rule ids are short generated strings like `Rk3x1`.
- Model outputs use `--json-schema` structured output with the label as an `enum` of
  the label set. The server also checks the label against the set (case-insensitive),
  drops matched rule ids that do not exist, and retries once on any failure.

## Model prompts (summary; full text in `server/models.ts`)

- **labelExample (model_1):** system "careful data annotator". The prompt holds the
  allowed labels, optional confirmed examples, an optional rubric rendered as
  `- [id] IF criterion THEN label = x` with refinement notes, and the item. It asks
  for `{rationale, label, matched_rule_ids}`.
- **assignLabel (model_2):** maps the annotator's rule (and the item it was written
  for) to one label, with a one-sentence reason.
- **refineRule (model_1):** gets the full rubric, the relevant sub-rubric, the item,
  and the selected rule. It writes one general refining condition (no IF/THEN), a
  label, and an explanation. The server strips IF/THEN in case the model echoes it.

## Stack, layout, styling

- Vite + React 19 + TypeScript frontend. Express backend run with tsx. Vitest for
  the deterministic tools. No database: all state is in localStorage (dataset, rubric
  versions, P1 outputs, batch rounds, test runs).
- Three columns: dataset table on the left, process tabs in the middle ("Build from
  examples", "Review batches", "Test", "Export"), and the rubric tree always visible
  on the right, since every process after P2 works on r8. The rule selected in P3 is
  highlighted in the rubric tree.
- Neutral light theme with one blue accent. Each label gets a fixed color from an
  8-color palette, used for badges and chips.
- Model calls run with concurrency 3. Rows fill in as results arrive. Each pending
  item shows a spinner, and a failed row has Retry.
- Sample dataset: 30 invented customer-feedback messages, labels bug / feature_request
  / question / praise.

## Verification

- `npm run typecheck`, `npm run build`, and `npm test` (5 tests) pass. The exported
  Python was checked to parse with `ast.parse`.
- All three model endpoints (`/api/label` with and without a rubric, `/api/assign`,
  `/api/refine`) were exercised against the real `claude` CLI. Each took about 4–8 s.
- The production server serves the built UI and the sample CSV. I had no browser
  automation, so I did not click through the UI. Every step is wired to a control as
  listed in the README table.

## Did the design remind me of a published system?

Somewhat, though the opaque identifiers left it ambiguous. The overall shape reminded me
of a group of HCI systems for LLM-assisted labeling and evaluation, where a person
writes natural-language criteria or rules from examples and the model applies them
to a dataset:

- **EvalGen** ("Who Validates the Validators?", Shankar et al., UIST 2024). It has
  criteria that users write or the LLM suggests, LLM grading of outputs, human
  thumbs-up/down on samples, and alignment reporting.
- More loosely, rule- or codebook-based LLM annotation tools for qualitative coding
  and interactive rubric or decision-tree labeling. I could not name one paper with a
  `tool translate → formal` export of a rule tree.

What came from that background knowledge rather than from the design:

- Reading `r8` as a set of natural-language criteria/rules applied by an LLM labeler,
  rather than, say, a knowledge graph or a workflow. This is the biggest inferred
  choice.
- Showing agreement between the labeler and confirmed labels in the test run
  (EvalGen-style alignment). It is display only and adds no step.
- Using confirmed labels from earlier batches as few-shot context for the labeler.

The tree structure with refinements, the extract heuristic, the Python export, the
domain (customer feedback), and the UI layout are my own choices, made to fit the
expression structure.
