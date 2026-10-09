# PLAN — implementing "System X" from design.json

The design gives only the seven expressions: no goal, no description, no
representation descriptions, no references, no images. Every meaning below is
inferred from the structure and is the recommended default (taken without
waiting, as instructed).

## Interpretation

A **rubric-guided LLM labeling workbench**.

- `r1` is a dataset the user uploads (CSV). The user picks the text column and
  the label set.
- `model_1` is the **labeler**: given a record and the current rubric it writes
  a rationale and a label. Every `[model_1 generate]~` is this role.
- `model_2` is a **criterion classifier**: given a criterion written by the
  user it assigns the label that criterion implies.
- `r8` is the **rubric**, a tree (graph) of rules. Each rule is
  `{criterion text, label}`; child rules refine their parent. The rubric is
  built (P2), refined from a misjudged example (P3), edited by hand (P4),
  applied to a batch with human correction (P5), test-run (P6), and exported as
  code (P7).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 dataset | artifact tabular | rows `{id, text, ...cols, gold?}` + text column + label set | `src/types.ts` `Dataset` |
| r2 example | artifact record | one selected row `{id, text, fields}` | `Example` |
| r3 rationale | artifact language | model_1 explanation of its label | `Labeling.rationale` |
| r4 label | label categorical | label from the label set (validated) | `Labeling.label` |
| r5 criterion | artifact language | user-written rule text for the example | `App` state `criterion` |
| r6 suggested label | label categorical | model_2's label for the criterion (validated) | `criterionLabel` |
| r7 chosen label | selection categorical | label the user confirms for the new rule | `chosenLabel` |
| r8 rubric | artifact graph | tree of `Rule {id, criterion, label, children}`; versions kept in history | `Rubric` |
| r9 path | artifact graph | sub-tree of rules model_1 reported as matched for the example (+ ancestors) | `extractPath()` |
| r10 selected rule | selection graph | a node of r9 | `selectedRuleId` |
| r11 refinement | artifact language | model_1-proposed new/refined sub-rule criterion | `Refinement.criterion` |
| r12 refinement label | label categorical | label model_1 proposes for r11 | `Refinement.label` |
| r13 chosen label | selection categorical | label user picks for the refinement | `refineLabel` |
| r14 batch | artifact record* | rows tool-selected from r1 for review | `selectBatch()` |
| r15 rationales | artifact language* | per-row rationale | `Labeling[]` |
| r16 labels | label categorical* | per-row label | `Labeling[]` |
| r17 test config | instruction record | `{size, source: all/gold/unlabeled, seed}` | `TestConfig` |
| r18 test rows | artifact record* | rows produced by executing the config | `executeTest()` |
| r19/r20 | language* / categorical* | per-row rationale + label | `Labeling[]` |
| r21 program | artifact formal | Python labeling module with rubric embedded | `translateRubric()` |

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| P1 Inspect | human select | click a row in the dataset table | `DatasetView.tsx` |
| P1 | model_1 generate~ | `POST /api/label` → `labelExample()` | `server/models.ts` |
| P2 Add rule | human specify | criterion textarea | `RuleBuilder.tsx` |
| P2 | model_2 assign | `POST /api/assign` → `assignLabel()` | `server/models.ts` |
| P2 | human select | label buttons (pre-selected with r6) | `RuleBuilder.tsx` |
| P2 | tool compose | `addRule()` | `src/rubric.ts` |
| P3 Refine | tool extract | `extractPath()` from rubric + matched rule ids | `src/rubric.ts` |
| P3 | human select | click a node in the path tree | `Refiner.tsx` |
| P3 | model_1 generate~ | `POST /api/refine` → `refineRule()` | `server/models.ts` |
| P3 | human select | label buttons | `Refiner.tsx` |
| P3 | tool compose | `addChildRule()` | `src/rubric.ts` |
| P4 Edit | human modify | inline-editable rubric tree (text, label, delete, move) | `RubricView.tsx` |
| P5 Review batch | tool select | `selectBatch()` – next N rows without gold label | `src/tools.ts` |
| P5 | model_1 generate~ | `/api/label` per row (concurrency 3) | `BatchReview.tsx` |
| P5 | human modify | accept/correct labels → written to dataset `gold`; loop "Next batch" | `BatchReview.tsx` |
| P6 Test | human specify | test config form | `TestRun.tsx` |
| P6 | tool execute | `executeTest()` sampling | `src/tools.ts` |
| P6 | model_1 generate~ | `/api/label` per row | `TestRun.tsx` |
| P7 Export | tool translate | `translateRubric()` → Python | `src/translate.ts` |

## Open choices (defaults taken)

- Stack: Vite + React + TypeScript frontend, Express backend (tsx), no DB.
- Model provider: `claude -p --output-format json --json-schema … --tools ""`
  with `CLAUDECODE` removed, behind `callModel()` in `server/llm.ts`.
- Persistence: browser localStorage (dataset, rubric versions, labels).
- Layout: left = dataset table; center = tabs for the processes; right =
  rubric tree (always visible because every process after P2 uses r8).
- Sample dataset: customer feedback messages, labels bug / feature_request /
  question / praise.
