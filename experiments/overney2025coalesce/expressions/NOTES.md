# NOTES — decisions the design did not determine

The design (`design.json`) gives 11 grammar expressions only. Its name is "System X", and its goal,
description, process names and descriptions, representation descriptions, references and images are all empty.
Everything below was my choice.

## Domain interpretation
- **What the system is:** I read the identifiers (`project_context`, `design_guidance`, `questionnaire`,
  `rewordings`, `quality_checks`, `topics`, `addition/deletion_suggestions`) as describing an **AI-assisted survey questionnaire design tool** for researchers.
- **project_context** (instruction record): fields `title, objective, targetPopulation, researchQuestions, constraints, notes`.
- **design_guidance** (instruction language): editable text with a default list of survey-methodology rules (neutral wording, one idea per question, exhaustive options, balanced 5-point Likert, demographics last). There is a "Restore default" link.
- **draft_prompt**: built by a template (tool_1). It is shown read-only under "Draft prompt" because the design has no human step on it. It is composed in the browser and sent as-is to model_1, so that model step sees only the draft_prompt.
- **questionnaire** record: `{title, introduction, questions:[{id, text, type, options[]}]}`. The types are `single_choice | multiple_choice | likert | rating | open_ended`.
- **reword_target / custom_reword_target** (selection record): `{questionId, part: question|option, optionIndex, text}`. Both question text and individual answer options can be reworded.
- **check_target**: a whole question (`{questionId, text, type, options}`).
- **quality_checks**: one pass/fail result with a severity (`none|minor|major`) for each of 8 fixed criteria: leading, double-barreled, ambiguous, jargon, negative wording, loaded, response options, length. There is also a one-line summary. The fixed criterion set is applied in code (missing criteria count as passed, unknown ones are dropped).
- **raw_rationales → rationales**: there is one rationale per failed criterion. The second model_2 call (`[model_2 modify]~`) rewrites each one into at most two plain sentences that quote the problematic words and end with a fix. The raw rationales stay visible in a collapsed "Raw rationales" section.
- **check_rewordings**: full revised question records that may change type and options. Each lists the criteria it `addresses` (filtered to the failed criteria) and gives an explanation.
- **topics**: 4–8 short labels, at most 10, deduplicated. The prompt asks for topics the survey *should* cover, so gaps can appear.
- **topic_assignments**: `{questionId, topics[]}` for every question. Topics outside the list and unknown question ids are removed in code.
- **topic_distribution**: an SVG horizontal bar chart of question counts per topic. Topics with no questions show "0 — gap" in red. The bars are clickable and keyboard-focusable, and clicking one is the `[human select]` of addition_topic / deletion_topic.
- **addition_suggestions**: 3 new question records, each with a rationale.
- **deletion_suggestions**: `{questionId, reason}`. These are checked in code against the questions assigned to the selected topic.

## Model roles and prompts
- `model_1` = `sonnet`: questionnaire generation, fixes after the check, topics, assignment, additions and deletions. `model_2` = `haiku`: context suggestions, rewordings, the quality check and rationale refinement. My reasoning was that model_2 handles the frequent, quick assistive steps. Both can be changed with `MODEL_1` / `MODEL_2`.
- Every call shares one system prompt ("expert survey methodologist… respond only with JSON"). Each operation has its own user prompt in `lib/operations.js`, and that prompt is built only from the representations in the state before that step. For example, the quality check (process 6) does not get project_context, because the design's state for that step doesn't include it.
- Structured output uses the CLI's `--json-schema`, with a fallback that extracts JSON from the text. Every output is then validated and normalised in code (choice questions need ≥2 options, rating questions default to 1–5, open-ended questions get no options, empty or duplicate items are removed, ids are checked).
- The CLI runs with `--tools ""` and `--no-session-persistence`, and each call times out after 240 s.
- Counts: 3–6 context suggestions, 4 rewordings, 3 check rewordings, 3 additions.

## Interaction details
- **Layout:** three columns. Left: context form, suggestions, design guidance, draft prompt and the Generate button. Centre: the questionnaire editor (the main artifact). Right: tabs "Assistant" (processes 4–7, 10, 11) and "Topic coverage" (processes 8, 9). Below 1100 px the columns stack.
- **Process 1 loop:** context suggestions appear as dismissible notes. The user edits the form, then clicks "Suggest again", which replaces the previous round (earlier rounds are not kept, since nothing compares them).
- **Process 3:** inline editing of the title, introduction, question text, type and options. There are also add/remove option, move up/down, delete and add question controls. A new version is committed on `change` (blur), not on every keystroke.
- **questionnaire_1 → questionnaire_2:** every change records a labelled version ("Reworded Q2", "Removed Q5 (Topic)"). Undo and a History dropdown revert to any earlier version, and a revert is itself recorded as a new version.
- **Select → modify pattern** (processes 4, 5, 7, 10, 11): the candidates are radio cards. The chosen candidate opens as an editable field or form, which is the `[human modify]` step, and only an explicit Apply / Insert / Replace / Remove button changes the questionnaire. Applied items leave the list, so the user can pick another.
- The selected question gets a blue border. The current reword or check target is highlighted in yellow in the editor and quoted in the Assistant panel.
- **Process 10:** the user chooses the insert position (default: at the end). The new question is tagged with the selected topic in `topic_assignments`. This is a bookkeeping update so the chart reflects the insert; it is not in the design and makes no extra model call.
- **Process 11:** removal is confirmed by the button. Undo restores the question.
- **Process 9 (topic editing):** the user can rename, delete or add topics, and labels must be unique and non-empty. After an edit the chart is greyed out and processes 10/11 are disabled until "Re-assign questions", which reruns process 8's `[model_1 assign]` with the edited topics (topics_2). I added this because the design does not say how topics_2 feeds back into assignments. When the questionnaire changes after an analysis, a notice offers "Re-assign".
- Regenerating the questionnaire asks for confirmation, clears the topic analysis, and keeps old versions in History.
- **Loading and errors:** a spinner with a message is shown for each step, and the triggering button is disabled while it runs. Failures appear as a red toast. A "Regenerate" or "Check again" link is available on every generative result.
- A "Load example" button fills in a sample project (remote work and wellbeing).

## Data, persistence, libraries
- **Stack:** Node 20 with zero npm dependencies. `node:http` serves the static frontend and `POST /api/<operation>`. The frontend is vanilla ES modules with no build step. `lib/schemas.js` and `lib/tools.js` are shared by browser and server (and are the only `/lib` files served).
- **Persistence:** browser `localStorage` autosave, plus Export JSON and Import. The server keeps no state.
- **Tests:** `node --test` with an offline mock provider (`MOCK_MODEL=1`, `lib/mock.js`). I also checked every operation against the real CLI and walked through every process in headless Chromium, with both mock and real models (the Playwright script is kept outside the repo).
- **Styling:** neutral system font, a light grey background with white panels and a blue accent. Pass/minor/major are shown as green/orange/red badges, and context suggestions as amber notes.

## Did the design remind me of a published system?
Yes, loosely. The combination of LLM questionnaire generation from a project context, rewording of single items, quality checks against survey-design criteria (leading, double-barreled, etc.), and a topic-coverage view for adding or removing questions looks like recent HCI research prototypes for **LLM-assisted survey and questionnaire design**. I can't confidently name one paper whose interface I could reproduce. I did not look one up, as instructed.

Choices that came from general knowledge rather than from the design:
- The **list of quality criteria** (leading, double-barreled, ambiguous, jargon, negative wording, loaded, response options, length) comes from standard survey-methodology textbook guidance, not from the design.
- The **default design guidance text** also comes from general survey-methodology knowledge.
- Reading **topics** as a *coverage* analysis (with "0 — gap" bars) and **deletion suggestions** as a way to *shorten* the survey comes from my general sense of how such tools help researchers balance coverage against length. The design only says topics are generated, assigned and shown visually.
- The context field names (objective, target population, research questions, constraints) come from how survey research projects are usually described.

None of the layout or visual style came from a specific system.
