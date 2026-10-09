# NOTES — decisions the design did not determine

The design gives only nine expressions. It has no name, goal, description, process descriptions, representation
descriptions, references, or images, so everything below is my choice.

## Interpretation
- **Domain.** I read it as qualitative coding of text (snippets + codebook + themes). The vocabulary (snippets, codebook,
  themes, codes, rationales) points to it strongly, but the design never states it.
- **One application, one workspace.** All nine processes share `snippet_1`, so they run as panels of one coding screen
  for the selected snippet, not as separate modes.
- **Trigger for process 3.** The design gives no trigger, so it runs when the user clicks "Get AI recommendations".
  Results are cached per snippet, and "Regenerate" reruns the model and clears the decisions, questions, and answers
  for that snippet. Earlier runs are not kept, because no step compares them.
- **Process 5/8 trigger.** Both run automatically on the server as soon as a decision is posted. Changing a decision recomputes them. Rejecting a previously accepted recommendation removes its accepted theme.
- **accepted_theme vs human_themes.** These are different identifiers, so I store them separately. Accepted themes
  appear as green "AI ·" chips below the human checkboxes and are not merged into `human_themes`.
- **Process 9 candidates.** `missed_theme` is picked only from human themes that no recommendation covers. The card appears only after recommendations exist.
- **Process 6/7.** Process 7 begins from `visible_rationale`, so "Correct this highlight" appears only while a
  rationale is highlighted. Corrections are recorded as feedback. They do not change the recommendation, because the
  design has no step that writes them back.
- **Feedback use.** Rationale feedback, missed-theme feedback, and answers are stored and exportable, but they do not
  reach the model, because no expression feeds them back. A future design could add that loop.

## Data formats
- `codebook`: `{themes: [{name, definition, example}]}`. The `definition` and `example` fields exist so that the
  `[tool extract]` step in process 2 has something to extract.
- `snippet`: `{id, text}`.
- `embeddings`: 12 fixed, named semantic dimensions (sentiment, work, family, technology…) with values in 0..1,
  produced by model_1. No API key was available and the Claude CLI has no embedding endpoint, so model_1 is an LLM
  asked to act as an encoder. In model 2's prompt the vector is passed as a "semantic profile", and in the UI it is
  shown as bars under "Model details". This is the weakest mapping in the build. A real embedding model can replace it behind `callModel`/`translateToEmbedding`.
- `recommendation`: `{id, theme, confidence, rationales[]}`. `[tool compose]` groups rationale-level predictions by
  theme, and the confidence is the maximum over the theme's rationales. Recommendations are sorted by confidence.
- `recommendation_decision`: `accept | reject`. `answers`: `yes | no` per question.
- `questions` are produced by a template (it is a `[tool compose]` step, not a model): three for an accepted
  recommendation and three for a rejected one.
- Feedback records: `{type, snippet_id, theme/missed_theme, original_rationale?, corrected_rationale | rationale, at}`.

## Model prompts and validation
- model_1 and model_2 have separate system prompts (`--system-prompt`). model_2's system prompt holds the codebook as
  its fixed label set. The expression's state for process 3 contains only the snippet, and I treat the codebook as the
  classifier's configuration rather than as prompt input.
- Each model operation has its own prompt: translate (embedding), extract (verbatim spans, 0–6), and assign (theme +
  confidence per span). All prompts ask for JSON only, and the parser accepts fenced or bare JSON.
- The constraints are enforced in code: a rationale must be an exact substring of the snippet, a theme must be a
  codebook name (case-insensitive match), and confidence is clamped to [0,1]. Invalid items are dropped.
  User-selected spans for P7/P9 are also checked against the snippet text.
- The CLI runs with `--tools ""`, a 180 s timeout, and default model `sonnet` (overridable with `CLAUDE_MODEL`).
  Concurrent requests for the same snippet share one in-flight run.

## Stack, layout, styling
- Node 20 `node:http` server with no dependencies, plain-JS ES-module frontend with no build step, JSON-file persistence,
  and `node --test`.
- Three-column layout: snippet list (left), coding workspace (centre: snippet text → your themes → AI
  recommendations → missed themes), codebook with definition/example (right).
- Interaction: the snippet text is set in a serif font. A selected recommendation card expands to show its rationale
  quotes, Accept/Reject, and Yes/No questions. Rationale highlights are yellow `<mark>`; pending user selections are
  blue. The user selects text by dragging over the snippet, then confirms with Submit.
- Sample data: 10 invented remote-work interview excerpts and a 7-theme codebook. "Import data" replaces them with
  pasted JSON, and "Feedback log" shows and downloads all human feedback.

## Verification
- `npm test`: 8 tests pass, covering every tool step, the validation, and the P3 pipeline with mocked models.
- Live run with the real CLI: P3 returned validated rationales and a recommendation in ~11 s. P4/P5/P8/P7/P9 were exercised through the API and in headless Chromium with no console errors. Every transformation can be reached in the UI.

## Did the design remind me of a published system?
Yes, broadly. AI-assisted qualitative coding tools from HCI research: highlighted rationale spans next to AI code
suggestions, accept/reject, and feedback on missed codes. The closest are **PaTAT** (Gebreegziabher et al., CHI 2023,
human-AI collaborative qualitative coding with explainable suggestions) and, more loosely, **CoAIcoder** and
**Cody** (Rietz & Maedche, rule-based coding suggestions). I did not consult any of them, and I do not recall a system
with this exact combination: embedding → rationale extraction → theme assignment → per-decision follow-up questions
→ missed-theme feedback.

Choices that came from that general knowledge rather than from the design:
- reading the whole design as qualitative coding of interview data, and the remote-work sample dataset;
- the codebook fields `definition` and `example`, which are common in qualitative codebooks;
- showing rationales as highlighted spans inside the snippet, and treating "missed theme" as the researcher
  highlighting evidence for a code the AI did not suggest;
- the wording of the follow-up questions (helpfulness, confidence calibration, rationale accuracy), which echoes
  common explainable-AI evaluation questionnaires.
