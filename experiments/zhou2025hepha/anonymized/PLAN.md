# PLAN — System X

The design has no goal, description, representation descriptions, references, or images.
Only the typed expressions are given, so every identifier's meaning below is **inferred** from its role,
medium, and position in the flow. Per the experiment instructions, I take my recommended defaults
without waiting for confirmation.

## Inferred interpretation

An **interactive, rule-based image labelling workbench**:

1. The user loads an image collection plus a few reference/exemplar images and a label set, then
   specifies what attributes to extract and how. A vision-language model extracts a structured
   attribute schema and one attribute record per image.
2. The user selects images and assigns labels. A deterministic learner synthesizes human-readable
   labelling rules (a small DSL) from the attribute records and the human labels, applies them to
   every image, scores each rule, and selects images worth reviewing next.
3. The user loops: selects more (often the suggested) images, labels or relabels them, rules are
   re-synthesized, re-applied, re-scored. Earlier rounds are kept.
4. The user can edit the rules directly, guided by per-condition diagnostics; edited rules are
   re-applied and re-scored.

## Representations

| id | type (role medium) | inferred contents | code |
|---|---|---|---|
| r1 | artifact visual* | dataset images to be labelled | `server/store.ts` `images`, `web/src/components/ImageGrid.tsx` |
| r2 | artifact visual* | reference/exemplar images (optionally tagged with a label) that help the model discover discriminative attributes; consumed by extraction | `store.references` |
| r3 | label categorical* | the label set (fixed categories) | `store.labels` |
| r4 | instruction record | attribute specification: goal text + attributes the user wants (name, type, allowed values) | `store.attributeSpec` |
| r5 | instruction record | extraction settings: max attributes, let model propose more, batch size, extra notes | `store.extractionConfig` |
| r6 | artifact record* | one attribute record per image `{imageId, values:{attr:value}}` | `store.records` |
| r7 | artifact record* | attribute schema `{name, type, values[], description}` | `store.schema` |
| r8 / r14 | selection visual* | images the human selected in the grid (process 2 / 3) | `web` `selection` state |
| r9 | label categorical* | human-assigned labels per image (versioned per round) | `store.humanLabels` |
| r10 | artifact formal* | rules in a small DSL: `IF shape = "circle" AND size > 2 THEN "warm"` | `server/rules.ts` |
| r11 | label categorical* | labels assigned by applying rules (or `?` abstain) | `store.ruleLabels` |
| r12 | evaluation numeric* | per-rule metrics: coverage, precision & conflicts on human labels; + overall accuracy | `server/evaluate.ts` |
| r13 | selection record* | suggested images to review: `{imageId, reason, score}` | `server/evaluate.ts` `suggest` |
| r15 | evaluation numeric* | per-condition diagnostics: effect on coverage/precision of dropping each condition | `server/evaluate.ts` `diagnose` |

## Transformations

| process | actor op | implementation |
|---|---|---|
| 1 | human specify | `SetupPanel.tsx` spec + settings form |
| 1 | model extract ~ | `server/extract.ts` (schema discovery + batched per-image extraction) via `server/llm.ts callModel()` |
| 2 | human select | click / shift / ctrl-click / drag-box in `ImageGrid.tsx` |
| 2 | human assign | label buttons + number keys in `LabelBar.tsx` |
| 2 | tool generate | `server/rules.ts synthesize()` sequential-covering rule learner |
| 2 | tool assign | `server/rules.ts applyRules()` interpreter |
| 2 | tool evaluate | `server/evaluate.ts evaluateRules()` |
| 2 | tool select | `server/evaluate.ts suggest()` |
| 3 | same chain as 2, a new round, loops back; rounds kept in history | `server/rounds.ts runRound()`; "Rounds" panel |
| 4 | tool evaluate (diagnostics) → human modify (rule editor) → tool assign → tool evaluate | `RuleEditor.tsx`, `/api/rules/diagnose`, `/api/rules/apply` |

## Open choices and defaults taken

- Stack: Node 20 + Express (TypeScript via tsx) backend, React + Vite + TypeScript frontend, single package.
- Model provider: Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` unset), behind `callModel()` in `server/llm.ts`.
- Persistence: one JSON project file in `data/project.json`, images under `data/images/`.
- Demo data: a script generates a synthetic shapes dataset (PNG) so the app can be tried without uploads.
- Layout: three columns — setup/rules on the left, image grid center, rule/inspection on the right.
