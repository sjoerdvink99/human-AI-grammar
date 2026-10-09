# NOTES — decisions the design did not determine

The design gives five expressions and their connections. It has no goal, no
system or process descriptions, no representation descriptions, no references,
and no images. That means almost everything beyond the step structure is my choice.

## Domain and meaning (the largest decision)

- **Purpose:** I read the system as a *prompt rewrite / robustness workbench*. A text (r1)
  is rewritten under an instruction record, a second model produces text from the
  rewritten version, and a third model judges the pair. Other readings fit the same
  structure equally well, for example red-teaming or style transfer with a downstream
  reader, so this is an interpretation and the design does not imply it.
- **Model roles:** model_1 = rewriter, model_2 = judge/evaluator, model_3 = target model
  (plain helpful assistant), model_4 = suggestion coach. Each has its own system prompt. All use
  the same CLI model (`sonnet`, configurable with `MODEL`).
- **r1** = source prompt; **r2\*** = strategy library `{id,name,description,instruction}`, seeded with 6
  strategies (paraphrase, casual, typos, verbose context, terse, non-native).
- **r6 / r14** categorical = `pass | fail` ("does the response adequately fulfil the prompt").
  I added no rationale, because the design says categorical.
- **r7** = `{objective, success_criteria}`; **r8** = strategy family from
  `paraphrase | tone | structure | noise | persona`.
- **r9** = record `{candidates:[{name,instruction}]}` (4 requested, 2–6 accepted). **r10\*** = 0–10
  score per candidate. **r11** = argmax (ties go to the earliest candidate).
- **r15\*** = prompt library (5 seeded prompts, shared store). It is kept separate from r1, but r1 can be loaded from it.
- **r16** = free-text rewrite goal; **r17** = `{variants_per_prompt 1–5, intensity light|medium|heavy, preserve_meaning}`.
- **r19\*** = variants grouped per selected prompt (`[prompts][variants]`), validated for exact shape.
- **P3 loop** (`human modify` back to r16+r17+r18*): I implemented it as editing the goal,
  config, or selection and pressing "Refine & generate again". Each round is kept as a "Round n" tab so
  you can compare rounds. The design gives no stop condition; the user stops when satisfied.
- **P4/P5:** r20 is the variant clicked in the active round. r21 is that variant in an
  editable textarea. P5's suggestions are built from r16 (the goal *of the round that
  produced the variant*) plus the **unedited** r20, as the expression says. Clicking a
  suggestion loads it into a composer (r24) for editing.
- **Prompt discipline:** each model prompt uses only the representations in the state
  before that step. For example, P2's rewrite sees r1 and r11 but not r7, and the judge sees only the
  rewritten prompt and the response, not the original.

## Triggers

- P1: you select a strategy and press one button that runs modify → target → judge in sequence.
- P2: one "Run automatic test" button runs all six steps, showing each one as it finishes.
- P3: the "Generate variants" button. P4/P5: they start when you click a variant, and each model step has its own button.

## Stack, data, UI

- Node 20 built-in `http` server, no dependencies, vanilla JS/CSS front end, no build step.
- Persistence: `data/store.json` holds only the libraries. Runs and rounds live in browser memory.
- Model calls: `claude -p --output-format json --model sonnet --tools "" --system-prompt …`,
  with the prompt sent on stdin and `CLAUDECODE` removed. When JSON is expected, the code pulls JSON out of the reply,
  validates it with the `src/schemas.js` validators, and retries once with the error message.
  The 180 s timeout is configurable.
- No streaming: the CLI JSON mode returns whole results. Each step shows a spinner, and errors are
  shown inline in that step. To regenerate, run the step again ("Run again", "Regenerate suggestions").
- Layout: a top bar with tabs (Manual test, Auto test, Batch workbench, Library). The shared r1
  panel appears above the P1/P2 tabs. P1 strategies are a card grid. The P2 pipeline is a vertical step list,
  and scores are horizontal bars with the selected candidate highlighted. The batch workbench is two columns:
  generation on the left, the selected variant with edit/test and suggestions on the right.
- Styling: neutral light theme, blue accent, green/red verdict badges.
- Tests: `node --test` covers validators, tool selection, JSON extraction, and the P2/P3 pipelines with
  a mock model (`MOCK_MODEL=1`). I also exercised every endpoint once against the live CLI.
  I did not check the browser UI in a real browser. `app.js` only passed `node --check`.

## Did the design remind me of a published system?

Not of one specific system I could name with confidence. Parts of the structure match
families I know:

- In P2, an attacker/rewriter LLM proposes strategies, a judge scores them, the best is picked, and the
  target responds and is judged. This resembles automated LLM red-teaming / jailbreak
  frameworks (PAIR- or TAP-style attacker–target–judge loops) and prompt-optimization loops
  such as APE/OPRO.
- P3–P5 (batch rewriting of a prompt set, picking and hand-editing variants, model
  suggestions) resemble interactive prompt-engineering tools such as ChainForge or
  PromptMaker-like interfaces.

Choices that came from that knowledge rather than from the design:
- Naming model_3 the "target" and model_2 the "judge", and making r6/r14 a pass/fail verdict on a
  (prompt, response) pair, comes from the attacker–target–judge pattern.
- Making r2/r9/r11 "rewrite strategies" with a name and instruction comes from strategy-based
  red-teaming / prompt-mutation work.
- I deliberately framed the domain as benign robustness testing (typos, tone, paraphrase)
  and not jailbreaking. That was my choice; the design does not specify it either way.
