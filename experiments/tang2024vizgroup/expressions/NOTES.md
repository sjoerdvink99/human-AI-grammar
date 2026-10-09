# NOTES — decisions the design did not determine

`design.json` gives only the nine expressions. It has no goal, system or process descriptions,
representation descriptions, references, or images. Everything below is my choice.

## Domain and data
- **Domain**: an instructor dashboard for a live, collaborative programming class. I inferred this
  from the identifiers: code_submissions, test_results, chat_messages, group_discussion_summaries,
  live_metrics, student_histories, notifications, trackers, alerts.
- **Input source**: the design has no step that produces code_submissions or chat_messages. I added
  a deterministic replay of a scripted class, `server/sim.js`: 4 groups × 3 students, 3 exercises,
  50 simulated minutes, with personas: productive, off-topic, frustrated, same error repeated. There
  is also a student page (`/student.html`, `POST /api/events`) for live input. I treat these as data
  sources, not transformations.
- **Exercises**: three small JavaScript functions with four unit tests each. Student code runs in
  `node:vm` with a 200 ms timeout (`tool_1 execute`).
- **Time**: a simulated clock in minutes, with play/pause, speed, +1 min, jump to end, and reset.
- **Record formats**: invented. The fields are listed in PLAN.md and `server/state.js`.
- **message_categories**: a fixed set of 8 values (question, help_offer, debugging,
  code_discussion, coordination, social, off_topic, frustration). The values are enforced with a JSON
  schema enum and checked again in code.
- **live_metrics**: one row per student with 12 numeric metrics plus the last error. These metrics
  are also the vocabulary for notifications and for `issue_attributes`.
- **conversation_embeddings** (`model_2 translate`): the CLI has no embedding endpoint. Instead, a
  separate model role scores each message on 15 fixed semantic axes in [0, 1]. The code checks the
  vector length and clamps the values. This is the weakest mapping. To use a real embedding model,
  swap it in `embedMessages`.
- **topic_clusters** (`tool_2 assign`): k-means with deterministic k-means++ seeding. k ≈ √(n/2)+1,
  capped at 7. Clusters are renumbered by size.
- **conversation_topics** (`tool_3 match`): each message gets its cluster's topic label. The UI shows
  each group's top three topics.
- **student_histories**: a per-student timeline of submissions with results and messages with
  topics, plus that student's metrics row.
- **identified_issues → ranked_issues → top_issues**: per-student issues with severity 1–3, then
  merged and scored 0–1 by a second model call. The top k = 3 are kept.
- **issue_attributes**: one live metric per top issue, as an enum of metric keys.
  **historic_suggestions** turns each one into an "alert + tracker" rule using a per-metric default
  threshold.
- **interaction_suggestions** (deterministic compose): up to 4 rules for the selected metric:
  - watch this student
  - any student
  - a tracker counting matching students
  - this student's group

  The threshold is set just past the selected value in the concerning direction, but never laxer
  than the metric's default.
- **Notification configuration**: name, kind (alert, tracker, or both), scope (all, a group, or a
  student), metric, operator, and threshold. It is validated on the server.
- **Trackers and alerts**: every notification is tracked. `tracker_counts` stores one row per
  simulated minute, and the latest value within a minute wins. An alert fires once when a (rule,
  student) pair starts matching. It can fire again only after the pair has stopped matching. Process
  9 uses student_histories only for alert context, and only when a history analysis has run;
  otherwise the context is the student's last error.

## Triggers (no process descriptions)
- **Process 1**: test execution and metrics run on every event or clock tick. Message categorisation
  and group summaries run automatically, are queued, and only re-summarise groups that have new
  messages. A failed categorisation retries after 5 s.
- **Process 2**: automatic after every 12 new messages, plus a "Recluster topics" button.
- **Process 5**: on demand, via the "Analyse student histories" button, because it makes 4 model
  calls over all histories. It can be re-run.
- **Processes 8 and 9**: on every metrics update.

## Layout, styling, interaction
- **Layout**: a dark top bar holds the clock controls, a status pill for each generative step, and
  a call counter. The main area holds the dashboard, with the focus panel below it. A sticky right
  sidebar has four tabs: Suggestions, Notifications, Trackers, Alerts.
- **view_mode**: a segmented control with three modes.
  - **Groups**: group cards with an AI summary, topic chips, and student tiles.
  - **Students**: tiles sorted by concern (stuck > idle > working > done).
  - **Topics**: cluster cards with per-group bars and sample messages.
- **Student status** (my heuristic):
  - done: all exercises solved
  - stuck: same-error streak of 3 or more, or any frustration message
  - idle: idle for 8 minutes or more
  - working: anything else
- **focus (selection spatial)**: click a card or tile, or drag a rectangle (brush) across the view.
  - Brush rule: pick the outermost items that are fully inside the rectangle. If none are fully
    inside, pick the innermost items it touches.
  - The focused_dashboard panel shows full detail for each selected item:
    - metrics table
    - latest code with syntax highlighting and failing tests
    - recent messages with category and topic
    - group chat logs and cluster messages
- **interaction_focus (selection record)**: click a metric chip on a tile, or a value cell in a
  focused table. This opens the Suggestions tab.
- **Process 6**: click a suggestion to select it, edit it in an inline form, then press "Activate".
  The form shows a live preview of which students would match now.
- **Process 7**: "+ New notification" on the dashboard opens a modal with the same form. Its scope
  is prefilled from the current focus.
- **Trackers**: an SVG step-area chart per notification, the current count, and who matches now.
- **Alerts**: toasts in the bottom-right corner that disappear after 9 s, plus an alert log.
  Clicking either one focuses that student.
- **Generative output (`~`)**: the status pills show running, done, or error, with the error message
  in a tooltip. Summaries show "Summarising…" or "(n new · updating…)". Process 5 shows which stage
  it is in.
- **Validation**: every model output is checked against a JSON schema and in code. Unknown ids,
  enum values, and malformed vectors are dropped. There is no human approval step before model
  results are shown, because no human step follows them in processes 1, 2, or 5. The human review
  happens when the instructor edits a suggestion in process 6.
- **Styling**: hand-written CSS, a neutral grey theme, one colour per group, and the system UI
  font.

## Libraries and infrastructure
- **Server**: Node ≥ 20 with no npm dependencies: `node:http`, Server-Sent Events that push the full
  state, debounced to 150 ms, and `node:vm`.
- **Frontend**: vanilla ES modules with hand-drawn SVG. No framework.
- **Persistence**: none; all state is in memory and Reset clears it. The full state is available
  at `/api/state`.
- **Tests**: `node:test` with the mock provider, covering all nine processes. A jsdom smoke test of
  the UI was run once from a temp directory and is not part of the repo.

## Model prompts (all in `server/process*.js`; `callModel` in `server/llm.js`)
- **Provider**: Claude Code CLI with `--json-schema`, which gives structured output, and `--tools ""`
  for no tools. The default model is `sonnet` for speed and cost. A separate model can be set for
  `model_1` and `model_2`. The prompt goes on stdin.
- **model_1 assign (categories)**: a system prompt defines the 8 categories. The input lists each
  message with its author and that student's latest test result.
- **model_1 generate (group summaries)**: 1–3 sentences per group on what the group discusses,
  where it is stuck, and how well members collaborate. The input is each group's progress line plus
  its categorised chat.
- **model_2 translate**: "You are an embedding function…", followed by the axis list.
- **model_1 generate (clusters)**: a distinct 2–5 word label and a one-sentence summary per cluster.
- **model_1 evaluate ×2**: first, issues with reusable names, evidence, and severity. Second, merge
  equivalent issues, list affected students, score 0–1, and sort.
- **model_1 generate (common issue summary)**: a 2–4 sentence paragraph for the instructor.
- **model_1 assign (issue attributes)**: pick one detecting metric per issue from the enum.
- Prompts that describe students tell the model to use names or they/them and not to guess
  pronouns. I added this after the first live run produced "He" for a student.

## Verification
- `npm run check` and `npm test` pass.
- **Live run with the Claude CLI** (jumped to the end of class):
  - all 53 messages categorised
  - 4 group summaries
  - 6 named topic clusters
  - process 5 found 21 issues, ranked into 14, with the top 3 turned into historic suggestions
- **Bug found and fixed in the live run**: a prompt starting with "-" was parsed as a CLI flag.
  Prompts now go on stdin.
- **jsdom smoke test** against the running server. Each of these was reachable:
  - view modes
  - click focus
  - metric chip → suggestions
  - select / edit / activate
  - manual notification
  - tracker charts
  - alert log and toast
- **Not verified**: drag-brush focus. It needs real layout geometry, which jsdom does not provide.
  It was not tested in a real browser because none was available.

## Did the design remind me of a published system?
Yes. The design strongly resembles **VizGroup** (Tang et al., CHI 2024, "VizGroup: An AI-Assisted
Event-Driven System for Real-Time Collaborative Programming Learning Analytics"). VizGroup is a
follow-up to **VizProg** (CHI 2023), which visualises students' programming progress in real time.
As I recall, VizGroup lets instructors monitor group chat and code in a programming class. An LLM
recommends "notifications" from co-occurring events, and these notifications can serve as trackers
or alerts. I did not look it up, and I do not remember its interface in detail.

What came from that recollection rather than from the design:
- My confidence that the domain is **small groups in a programming class with chat plus code**, and
  that the user is an **instructor**. The identifiers point this way on their own, but the memory
  settled it.
- Treating a **notification** as one configurable rule that can act as a **tracker** (counts over
  time), an **alert**, or both. In the design, processes 8 and 9 just consume the same notification
  sets.
- Framing suggestions as **notification recommendations**, both from the instructor's interaction
  with the dashboard and from analysis of past activity.

Everything else is my own invention and is not taken from VizGroup:
- the layout
- the view modes
- the brush focus
- the metric set
- the 8 message categories
- the axis-based "embedding"
- the k-means settings
- the simulated class and exercises
- all prompts, thresholds, and visual styling
