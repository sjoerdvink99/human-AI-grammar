# NOTES — decisions the design did not determine

The design gives typed expressions only: no goal, no description (system or process), no representation
descriptions, no references, no images, and opaque identifiers (`r1`…`r15`). Almost everything about *what*
the system is had to be inferred. The decisions below are mine.

## Interpretation of the representations

| id | design type | my interpretation |
|---|---|---|
| r1 | artifact visual* | the dataset images to be labelled |
| r2 | artifact visual* | reference / exemplar images, optionally tagged with a label; used only by extraction (they leave the state afterwards, matching the design) |
| r3 | label categorical* | the label vocabulary **plus** optional known ("gold") labels attached to dataset images. I gave it both meanings because r3 is present throughout, and process 4 evaluates rules without r9 in its state, so evaluation needs a label source other than r9 |
| r4 | instruction record | attribute specification: a goal sentence plus required attributes (name, type, value list) |
| r5 | instruction record | extraction settings: max number of attributes, whether the model may propose more, images per model call, free-text notes |
| r6 | artifact record* | one attribute record per image `{imageId, values, issues?}` |
| r7 | artifact record* | the attribute schema `{name, type, values, description, origin}` |
| r8, r14 | selection visual* | the set of images the user selected in the grid (whole images, not regions) |
| r9 | label categorical* | labels the user assigns to selected images (training examples for the rule learner) |
| r10 | artifact formal* | an ordered list of rules in a small DSL: `IF attr = "v" AND n > 2 THEN "label"` |
| r11 | label categorical* | labels produced by applying the rules; `?` when no rule applies |
| r12 | evaluation numeric* | per-rule metrics (images decided, coverage, precision against your labels and against known labels) and overall coverage/accuracy |
| r13 | selection record* | ranked suggestions `{imageId, reason, score, detail}` of images to review next |
| r15 | evaluation numeric* | per-condition diagnostics: change in images decided and in known-label accuracy if a condition (or the whole rule) is removed |

## Process / flow decisions

- **Triggers.** Process 1 runs when the user clicks *Extract attributes*. The whole tool chain of processes 2/3 (`generate → assign → evaluate → select`) runs automatically after **every** labelling action, because the design puts no human step between `[human assign]` and `[tool generate]`. Process 2 = the first round, process 3 = every later round (the loop back to the state with r9_1…r13_1 is implemented as "the newest round becomes current").
- **Process 4** starts when the user opens the *Edit rules* tab: diagnostics (r15) are computed for the current rules; *Apply* runs assign + evaluate and stores an "edited" round. Following the design literally, edited rounds are evaluated **without** r9 (training accuracy shown as —) and produce **no** r13 suggestions.
- **Labelling again after an edit** re-learns rules from scratch (process 3's `[tool generate]`), so hand edits are replaced; they remain in round history and can be reverted to.
- **Versions kept.** Every round (r9 snapshot, r10, r11, r12, r13) is stored; the Rounds tab shows a per-round accuracy line, a table, a rule diff and changed-image thumbnails between any round and the current one, and *Revert* (which also restores that round's r9).
- **Re-extraction** clears records, labels, and rounds (with a confirmation), because rules refer to the old schema.
- Extraction does not include the known labels (r3 gold) in prompts, only the vocabulary and reference-image tags, to avoid leaking answers into attributes.

## Model steps and prompts (`server/extract.ts`, `server/llm.ts`)

- One provider function, `callModel()`, spawning `claude -p --output-format json --allowedTools Read [--add-dir <images>]` with `CLAUDECODE` unset; the prompt goes on stdin; images are passed as file paths that the CLI reads with its Read tool. One retry on failure. JSON is pulled from the `result` field (fences stripped).
- `[model extract]` is split into two prompts: (1) **schema discovery** from r4, r5, label vocabulary, reference images and a sample of ≤6 dataset images; (2) **record extraction** per batch of images (default 6, 3 batches in parallel).
- Validation enforced in code, not only in the prompt: user attributes are always kept with their declared type/values; total capped at `maxAttributes`; names forced to snake_case; attributes named like `label/class/...` or whose values just restate the label set are rejected; categorical values normalised to lowercase; record values coerced to schema types; invalid values become `null` and are listed as `issues` (shown as ⚠ on tiles); a failed batch yields null records with the error rather than aborting.
- No streaming; a polled progress bar shows phase (schema / records n of N).

## Tool steps

- Rule learner: greedy sequential covering (CN2-style ordered decision list) with Laplace-corrected precision, ≤3 conditions per rule, ≤12 rules, minimum precision 0.6; candidate conditions are `=` for categorical/boolean values and `<` / `>` at midpoints for numbers. Deterministic. No default/ELSE rule, so unexplained images stay `?` and become suggestions.
- Interpreter: first matching rule wins.
- Suggestion ranking: contradicts your label (4) > contradicts known label (3) > no rule applies (2) > overlapping rules with a weakly supported winner (1.8) > decided by a weak rule (≈1–2); top 12.
- Diagnostics: leave-one-condition-out and leave-one-rule-out re-evaluation against known labels.

## Data formats & persistence

- Single JSON project file `data/project.json` (atomic write), uploaded images in `data/images/` with random names. Single project, single user, no auth.
- Known labels are attached at upload time via a "known label for the next upload" menu (no CSV import).
- Demo dataset is generated in code (a small PNG encoder in `server/demo.ts`): 36 images of 1–3 circles/squares/triangles in 8 colours, two sizes; labels warm/cool/neutral by colour; 6 labelled reference images; all dataset images have known labels.

## Stack, layout, styling, interaction

- Node 20 + Express 5 (TypeScript via tsx), React 19 + Vite, Vitest. No UI library, no state library, no database.
- Layout: dark top bar with a 4-step progress indicator (the four processes); three columns: collapsible setup panel (left, auto-collapses after extraction), image grid with label bar (centre), tabbed inspector (right: Rules, Edit rules, Rounds, Attributes).
- Tiles show three badges: ⚙ rule label (outlined, struck-through red if it contradicts your/known label), ✎ your label (filled), ● known label; dashed amber outline + "!" for suggestions.
- Selection: click, ⌘/Ctrl-click toggle, Shift-click range, drag a rubber band, click empty space to clear, Esc to clear. Clicking a rule selects the images it decides; clicking a suggestion selects that image.
- Labelling: coloured buttons per label, number keys 1–9, 0/Backspace to remove your label.
- Metrics are drawn as horizontal bars and KPI tiles rather than raw numbers; deltas coloured green/red.
- Rule editor: textarea with a syntax-highlighted overlay, live validation (unknown attribute/value/label, wrong operator for type) that blocks Apply.
- Label colours from a fixed 9-colour palette by vocabulary order.

## Did the design remind me of a specific published system?

Not one I can name with confidence. The shape of processes 2–4 — the user labels a few examples, deterministic
code **generates programs/rules** (formal), applies them to produce labels for everything, scores them, and picks
items to look at — reminded me most of **Snorkel / data programming** (Ratner et al.), where labelling
functions are code that produce labels or abstain and are judged by coverage, overlap and conflict. The visual
selection followed by synthesis of code also reminded me of **programming-by-example over images**, e.g. ImageEye
(neurosymbolic synthesis from user-selected objects in images), but the design's model-extracted records (r6/r7)
fit an attribute-then-rules pipeline better than object-level program synthesis.

Choices that came from that background knowledge rather than from the design:
- the `?` abstain label for images no rule covers, and *coverage* and *conflict* as rule metrics / suggestion reasons (Snorkel-style labelling-function statistics);
- treating r10 as a rule list over extracted attributes (an interpretable-classifier / labelling-function reading) rather than, e.g., image-processing code;
- the greedy sequential-covering learner (CN2-style rule induction is standard ML background, not something the design specified).

I did **not** implement region-level selection on images (as in ImageEye-style systems) even though `selection visual`
would allow it; I chose whole-image selection because the extracted records are per image.
