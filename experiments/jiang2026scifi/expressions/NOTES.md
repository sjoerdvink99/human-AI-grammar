# NOTES — decisions the design did not determine

The design gives four process expressions and nothing else: no goal, no description (system or per
process), no representation descriptions, no references, no images. Everything below was chosen by me.

## Interpretation of the whole system
- **Domain.** From the identifiers (`canvas`, `trope_database`, `seed_trope`, `additive_trope`, `storyline`,
  `consistency_frame`) I read this as a **fiction-writing ideation tool** built on narrative tropes.
- **How the processes connect.** One single-page app. Process 1 (building the canvas) is always available
  on the left. Processes 2, 3 and 4 are three tabs in a sidebar (Combine, Transform, Storyline). A fourth
  tab shows `trope_database` as a table. All share one canvas state.
- **canvas_1 / canvas_2 / canvas_3.** One persistent canvas object; the versions are points in the
  writer's editing, not separate copies. `canvas_1` is a starter example story (a cartographer, her
  smuggler brother, a harbor town whose coastline moves). Users can also clear it or restore the example.
- **Triggers.** Processes 2–4 run when the user presses the main button in the tab. Every step after the
  human `specify` runs automatically in sequence; each intermediate representation is shown as soon as
  it arrives (step list with spinner/check marks).
- **Loops.** P2/P3 loop back to the canvas through the human applying an inspiration; the button then
  reads "Combine again" / "Transform again". Every round is kept in a list (newest first, persisted) so
  rounds can be compared, and each can be removed. P4's loop is a check in code (see below).

## Representations (data formats)
- **canvas (graph):** `{blocks, links}`; a block has `kind` ∈ plot / character / setting, `title`, `text`,
  position. Links are directed. plot→plot links mean story order (solid arrow); any link involving a
  character or setting means association (dashed, no arrow).
- **trope_database (tabular):** a CSV of 60 generic narrative tropes I wrote myself (`id, name, category,
  description, example`), categories Character / Plot / Relationship / Setting / Situation / Narrative / Theme.
  No external dataset was used.
- **target_block_1, target_block_2, target_story_block_1 (selection categorical):** three separate target
  ids, one per mode. Clicking a block sets the target of the *currently open* tab; the target is marked on
  the canvas with a dashed outline and a "combine/transform/storyline target" chip.
- **combination_settings:** story context (pre-filled from the target block as "title: text", editable),
  optional pinned seed trope, optional pinned additive trope, additive strategy (similar / contrasting /
  random), number of inspirations (1–5, default 3), free-text guidance. Including the block text in the
  settings is how the block reaches the model steps, because the design's model-step states contain only
  the trope records and the settings, not the canvas.
- **transformation_settings:** context, optional pinned seed trope, intensity (subtle / moderate / radical),
  count, guidance.
- **storyline_settings:** direction (continue / bridge to next block / alternative version of the block),
  candidates (1–5, default 3), beats per candidate (2–8, default 4), guidance, minimum consistency score
  (3–5, default 4), max rounds (3, not exposed in the UI).
- **seed_trope / additive_trope:** `{trope, score, reason}` so the UI can say why a trope was chosen.
- **trope_attributes:** per trope: character roles, setting, conflict, key elements, tone.
- **combination_inspirations:** title, premise, howTheyCombine, blockText.
- **implicit_constraints / constraint_changes:** plain-text lists; changes are phrased "Instead of …, …"
  and shown indented under the matching constraint.
- **transformation_inspirations:** title, changedConstraint, premise, blockText.
- **consistency_frame:** target block, preceding and following plot blocks (graph walk over plot→plot
  links), characters and settings linked to that storyline (all of them if none are linked).
- **storyline_candidates:** title, one-sentence summary, beats.
- **consistency_assessment:** per candidate: consistent (bool), score 1–5, list of issues.

## Tool steps
- **[tool match] seed trope:** TF-IDF cosine similarity between the context and each trope's name
  (weighted ×2), category, description and example; simple stop-word list and plural stripping. If the user
  pinned a seed trope, it is used. If there is no word overlap, a deterministic hash of the text picks one.
- **[tool match] additive trope:** pinned trope, or by strategy: *similar* = most similar trope from a
  different category than the seed; *contrasting* = one of the least-similar third, rotated by a random seed
  so repeated rounds vary; *random* = any other trope.
- **[tool extract] consistency frame:** runs in the browser (pure function on the canvas) at the moment
  the user presses Generate.
- **[tool execute]:** a candidate passes if the evaluator marks it consistent *and* its score ≥ the minimum.
  If none pass, the app loops back and generates a fresh round from the same frame and settings (the
  assessment is deliberately not fed back, because the design's loop target state does not contain it), up to
  3 rounds. All rounds stay visible; failed candidates are dimmed but still usable.

## Model steps and prompts
- **Provider:** local Claude Code CLI behind `callModel()` (`server/model/provider.ts`), using
  `--json-schema` for structured output, `--tools ""`, `--no-session-persistence`, prompt on stdin,
  CLAUDECODE removed. 180 s timeout.
- **model_1 vs model_2:** model_1 = "creative story-development assistant" system prompt, default model
  `sonnet`; model_2 = "strict continuity editor" system prompt, default model `haiku` (faster, and a
  different model than the generator so it is not grading its own output). Both are env-configurable.
- **One prompt per operation**, built only from the representations in the preceding state (see
  `server/model/steps.ts`). Prompt wording, number of constraints (4–6), sentence counts for block text
  (2–5), and intensity phrasings are mine.
- **Validation:** every model output is validated in code (non-empty strings, array lengths, score range,
  every candidate assessed, indices in range); one automatic retry on validation failure, then an error is
  shown in the round. Server also clamps and whitelists every settings field.
- **No streaming:** the CLI JSON mode returns whole results, so "streaming" is shown per step.

## Human steps / interaction details
- **expand:** "+ Plot / + Character / + Setting" in the top bar, "+ Linked plot" in the block editor, and
  dragging from a block's right handle to another block's left handle.
- **modify (P1):** a bottom editor strip for the selected block (kind, title, text, delete); dragging to
  move; Backspace/Delete deletes selected blocks or links.
- **modify (P2/P3):** each inspiration card has an editable text box and three actions: *Replace block
  text*, *Append*, *New linked block*. Replace/append can be reverted (the previous text is stored with the
  round). Inspirations always apply to the target of the round that produced them.
- **P4 results:** each candidate is shown with its assessment beside it (score pips, verdict, issues).
  An "Add to canvas" button turns a candidate into a new plot block linked after the target. This is a P1
  `[human expand]` on the canvas, not a new step in P4.
- **Trope database tab:** search, category filter, and buttons to pin a trope as seed (Combine or
  Transform) or as additive trope.

## Stack, layout, styling
- Vite + React 19 + TypeScript; `@xyflow/react` v12 for the canvas (v13 was the newest version, but I pinned
  v12 because I know its API); Express 5 server run with `tsx`; Vitest for unit tests.
- Persistence: `localStorage` (canvas, settings, targets, all rounds). Runs left "running" by a reload
  are marked interrupted.
- Layout: canvas left, 460 px sidebar right with tabs; light, neutral palette; block kinds color-coded
  (plot blue, character orange, setting green) by left border; monospace step list using the design's own
  notation (e.g. `[model_1 generate]~ → combination_inspirations*`) so steps can be traced to the design.

## Verification
- `npm run build` (tsc + vite) passes; `npm test` passes 11 tests for the tool steps.
- Every endpoint was called against the real CLI, and a headless-browser walkthrough ran all four
  processes in the UI: P1 add/edit/delete, P2 combine → replace → revert, P3 transform → new linked block,
  P4 storylines (2 consistent candidates in round 1) → add to canvas, trope table (60 rows), with no console
  errors. Screenshots are in `docs/screenshots/`. Model latency was about 8–14 s per call.

## Did the design remind me of a published system?
Yes. The combination of a story canvas, a trope database, trope **combination** (seed + additive trope)
and trope **transformation** (changing a trope's implicit constraints) reminded me of **TaleStream**, a
research system for trope-based story ideation (roughly: Chou et al., ACM UIST 2025, "TaleStream:
Supporting Story Ideation with Trope Knowledge"). As instructed, I did not look it up, so my memory of its
details is vague and may be wrong.

What came from that recollection rather than from the design:
- Reading "trope" as TV-Tropes-style narrative tropes and the overall framing as story ideation (the
  identifiers point that way anyway; the memory made me more confident).
- Treating "implicit constraints" as the unstated conventions that define a trope and "constraint changes"
  as edits that subvert them.
- Treating the "combination" result as an *inspiration* for a selected canvas block rather than as finished prose.

What did **not** come from it: the trope dataset (written by me, not TV Tropes data), the TF-IDF matching,
the additive-trope strategies, the block kinds, the consistency-frame graph walk, the score-threshold
regeneration rule, the prompts, and the whole UI layout and styling. I don't remember how the original
handles storyline consistency or what its interface looks like, so process 4 and the UI are based only on
the design.
