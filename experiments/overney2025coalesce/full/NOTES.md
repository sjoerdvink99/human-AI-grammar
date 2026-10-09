# Implementation notes: decisions the design left open

The design (`design.json`) fixes which representations and steps exist and which actor performs each one. It has no references and no images. Everything below was my choice.

## Stack and infrastructure
- **Libraries**: one npm package in TypeScript.
  - React 18 + Vite 5 on the frontend.
  - Express 4 run through `tsx` on the backend.
  - zod 4 for schemas and validation.
  - vitest for tests.
  - No UI kit, no state library, no chart library.
- **Model provider**: the Claude Code CLI.
  - Each call runs `claude -p --output-format json --json-schema <schema> --tools "" --system-prompt <role prompt> --model <m>`.
  - The CLI starts with `CLAUDECODE` removed from its environment, in `os.tmpdir()`.
  - The prompt is sent on stdin.
  - Everything goes through `callModel()` in `server/llm.ts`.
  - The result is read from `structured_output`, or parsed from `result` if that is missing. It is then validated with zod.
  - A failed call is retried once. Timeouts are 240 s for model_1 and 120 s for model_2.
- **model_1 vs model_2**: the design only says both are "language models". I gave them separate configurations: `model_1 = sonnet` and `model_2 = haiku`, overridable with `MODEL_1` and `MODEL_2`.
  - model_2 handles the frequent, interactive steps: context suggestions, rewordings, the three classifiers, and rationale rephrasing.
  - model_1 handles drafting, topics, improvements, additions, and deletions, as the design assigns.
- **tool_1 "prompting library"**: implemented as plain template functions in `server/prompts.ts` (`composeDraftPrompt` and others). I did not use an external prompting library.
- **tool_2 "front-end framework"**: React renders the topic-distribution chart as hand-written SVG.
- **Persistence**:
  - One JSON file per project in `data/projects/`.
  - The client autosaves the whole project 700 ms after the last change.
  - The launch-page form is kept in `localStorage` until the project is created.
- **API style**: the model endpoints are stateless. The client sends the representations of the current state (`project_context`, `questionnaire`, and so on), so prompts are built only from what the preceding state holds, including unsaved edits.
- **No auth, no streaming.** Generative steps show skeleton or spinner loading states, an error message, and a regenerate button. A per-hook sequence counter discards stale responses.

## Data formats
- **project_context** fields:
  - `title`
  - `guideType` (survey / interview guide / conversation guide)
  - `goals`
  - `decisions`, the decisions the results will inform. I added this field, reading "engagement goals" broadly.
  - `community`
  - `mode` (online / in person / phone / mixed)
  - `targetMinutes`
  - `logistics` (free text)

  The design names only "engagement goals, community, and project logistics". The split into these fields is mine.
- **questionnaire**: `{title, sections:[{id,title,cells:[{id, kind:'text'|'question', text, format?, options?, timeEstimateSec?, explanation?}]}]}`.
  - Response formats: open, single choice, multiple choice, scale, yes/no.
  - Time estimates are in seconds.
  - The model returns the draft without ids; ids are assigned in code.
- **Versions**: `questionnaire_1 → questionnaire_2` is a new entry in `questionnaireHistory`, capped at 50 entries. **Undo** pops the latest entry. Typing in the same field within 2 s is merged into one version.
- **Selections** (`reword_target`, `check_target`, and so on) are `{sectionId, cellId}`. The panel resolves them by `cellId`, so a question that moves to another section keeps its results.
- **quality_checks**: `{readability:{flagged}, bias:{flagged}, specificity:{flagged}}`.
  - `raw_rationales` and `rationales` are `{dimension, text}[]`.
  - There is one entry per flagged dimension only. Unflagged dimensions just show "No issue found".
- **check_rewordings**: `{text, addresses: dimension[], explanation}`. Exactly 3 are required, and `addresses` is filtered to the dimensions that were flagged.
- **topics**: 3–10 short strings. A `topicsEditedByUser` flag marks topics_2.
- **topic_assignments**: `{cellId, topics[]}` for every question.
  - Code restricts topics to the known list (case-insensitive match) and drops unknown cell ids.
  - A signature of the question texts plus the topics detects when the analysis is out of date.
- **addition_suggestions**: `{text, format, options, explanation, timeEstimateSec, sectionId}`. An unknown `sectionId` falls back to the last section.
- **deletion_suggestions**: `{cellId, reason, timeSavedSec}`.
  - Only questions that are in the topic are kept.
  - At most n−1 are kept, so a topic is never emptied.
  - `timeSavedSec` is replaced by the question's own time estimate.

## Interaction details
- **Process 1 loop**: each long context answer has **✦ Suggest more detail**, which needs a non-empty answer.
  - Model_2 returns 3 suggestions. **Add** appends one to the textarea, which stays editable. **Dismiss** ignores them.
  - The user can repeat this on any question.
  - **Create project** is enabled when every free-text question has an answer.
- **Project creation** runs the draft (process 2) and topic identification (process 8, step 1) in parallel, behind a modal "Drafting…" overlay. If topic identification fails, the project is still created with no topics, and the Topics tab offers **Identify topics**.
- **Process 3**:
  - Inline editing of the questionnaire title, section titles, question wording, text cells, response format, options (for choice and scale formats), and time estimates.
  - ↑/↓ buttons reorder sections and cells. A cell moved past a section edge goes into the neighbouring section.
  - ✕ deletes a cell or section; deleting a non-empty section asks for confirmation.
  - **+ Question**, **+ Text**, and **+ Add section** add new items.
  - A "Why this question?" disclosure shows the model's explanation.
  - A total-time pill compares the sum of estimates with the target and turns orange when it is more than 15% over.
- **Processes 4, 5, 6** start from chips on each question card (**Reword**, **Custom reword**, **Check**).
  - Reword and Check run immediately.
  - Custom reword focuses the request field, which also submits with ⌘/Ctrl+Enter.
  - The side panel scrolls to the relevant block.
  - Results are scoped to the selected question and reset when another question is selected.
- **Select → modify**: picking an alternative opens an editable textarea pre-filled with it. **Replace question** writes it as a new version. This is the `[human modify]` after `[human select]`.
- **Process 6/7**:
  - The three classifiers run in parallel, then the rephrasing prompt runs. Each dimension gets a ✓ or ⚠ row with the friendly explanation, and the original model rationale sits under a disclosure.
  - If anything is flagged, process 7 starts automatically, implementing "When a quality check flags an issue" literally.
  - **Keep original question** dismisses the suggestions.
  - If the question text changes after a check, a stale-result note appears.
- **Process 8**:
  - Topics are generated at creation.
  - Classification runs on **Analyze topics**. The design says "the topic analysis feature uses model_1 to classify", so I made it a user action rather than continuous.
  - The chart has horizontal bars, one per topic (question count), stacked by section. It has a legend, hover tooltips, and a Chart/Table toggle.
  - Hovering a segment highlights its questions in yellow in the document.
  - Clicking a bar selects the topic.
- **Process 9**:
  - Topics can be renamed (✎ or double-click), removed (✕), or added.
  - Renames and removals are applied to the existing assignments directly.
  - Adding a topic, or any change to question wording, shows "Re-analyze to update".
- **Processes 10/11**: selecting a topic shows its questions (hover highlights them, click selects them in the document) and two buttons.
  - Each addition card has **Choose…**, which opens editable wording, format, time, and section, then **Add to questionnaire**. The new question is recorded as covering that topic.
  - Each deletion card shows the question, the reason, and the time saved, with **Delete question** behind a confirmation.
  - **Suggest deletions** is disabled for topics with fewer than 2 questions, matching "a topic containing multiple questions".
- **Extras not named as steps**:
  - **Regenerate draft** runs process 2 again from the existing context; the old version stays available through Undo.
  - **Re-identify topics** runs the first step of process 8 again.
  - Both re-run existing transformations; neither is a new step.

## Styling and layout
- Warm light-grey background, white cards, blue accent (#2b5fd9), system font, 14 px base size.
- Editor layout: the document on the left (max 780 px wide), and a fixed 400 px side panel with three tabs (Question assist, Topics, Context).
- Chart colors come from a validated 8-slot categorical palette in fixed order. Sections beyond 8 fold into "Other sections" in grey.
- Stacked segments have 2 px gaps and a rounded data end.

## Model prompts
- All prompts are in `server/prompts.ts`, with one builder per model operation.
- `design_guidance` is a 12-point best-practice list I wrote (`server/guidance.ts`). It covers plain language, one idea per question, neutral wording, specificity, matching format to need, exhaustive options, tying each question to a decision, time budgets, probes for guides, and inclusivity.
- Each classifier gets its own criterion text:
  - Readability: jargon or above roughly 8th-grade level.
  - Bias: leading, loaded, or assumption-laden wording.
  - Specificity: vague, double-barrelled, or missing a time frame.
- Neighbouring questions for rewording are up to two questions before and two after the target, across sections.

## Verification
- `npm run typecheck`, `npm run build`, and `npm test` (11 tests) pass.
- I called every model endpoint directly against the real CLI with a sample project, and each returned valid, validated output.
- I also walked through all 11 processes in a headless browser (Playwright), from the launch page to deletion: suggestions were added, a draft was created, and wording was replaced through reword, custom reword, and check-based improvement. The topics were analyzed, the chart tooltip highlighted questions, and a topic was renamed. One addition was inserted and one deletion was applied.
- Every transformation was reachable.
- The walkthrough found one bug, which I fixed: the guide-type buttons were inside a `<label>`, so clicking the label switched the type to "survey".

## Did the design remind me of a published system?
Yes, in part. A mixed-initiative tool that helps *civic leaders* write surveys, interview guides, and *conversation guides* reminds me of HCI research on LLM-assisted questionnaire and conversation-guide authoring for community engagement. It recalls work from the civic-tech and participatory-research community, such as MIT's Center for Constructive Communication and its facilitated community conversations. I do not remember a specific paper or system name with confidence, and I did not look one up.

None of my concrete choices came from knowing such a system. Layout, data model, prompts, the three-tab side panel, and the auto-triggered improvements all come from the design text and the grammar's mapping rules. Two small touches may have been shaped by general familiarity with facilitated community conversations rather than by the design:
- Text cells in conversation guides are often written as facilitator script. The model produced "FACILITATOR SAYS:" text on its own; I only told it to use text cells for "introductions, instructions, transitions, interviewer probes".
- The guidance item about follow-up probes for interview and conversation guides.
