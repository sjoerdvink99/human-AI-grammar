# System X — live class monitor

![Screenshot of the rebuilt app](screenshot.webp)

Helps programming instructors watch students' coding progress and group discussions as they happen. Language models
analyse learning difficulties and recommend trackers and alerts, which the instructor can customize. Built from the
Human-AI grammar design in [`design.json`](design.json) (plan: [`PLAN.md`](PLAN.md), decisions: [`NOTES.md`](NOTES.md)).

## Run

```bash
npm install
npm start                 # http://localhost:3000  (instructor dashboard)
                          # http://localhost:3000/student.html  (join the class as a student)
npm test                  # node:test, uses the mock model provider
npm run check             # syntax check (there is no build step)
```

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`) on the PATH and logged in. Every model step runs
`claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment.

| env var | default | meaning |
| --- | --- | --- |
| `MODEL_PROVIDER` | `claude-cli` | `mock` = deterministic stand-in (tests) |
| `CLAUDE_MODEL` | `haiku` | model for model_1 (and model_2 unless `CLAUDE_EMBED_MODEL` is set) |
| `MODEL_CONCURRENCY` | `3` | max parallel CLI calls |
| `SIM_SPEED` | `6` | session clock speed relative to real time |
| `WARMUP_MINUTES` | `8` | simulated class minutes fast-forwarded at start |
| `PORT` | `3000` | |

A classroom simulator (18 students, 6 groups, 4 JavaScript exercises) stands in for a real class; real students can
join through the student client. Data lives in memory for one server run (`GET /api/export` dumps it).

## Design → code

Actors: model_1 = LLM (`MODEL_ROLES.model_1` in `server/llm.js`), model_2 = embedding model (`MODEL_ROLES.model_2`),
tool_1 = unit test runner (`server/sandbox.cjs`), tool_2 = clustering (`server/p2_topics.js`),
tool_3 = this web application. All model calls go through `callModel()` in `server/llm.js`.

| process | transformation | code |
| --- | --- | --- |
| 1 Analyze Live Student Activity | tool_1 execute | `runUnitTests` — `server/p1_activity.js`, sandbox `server/sandbox.cjs` |
| | model_1 assign | `assignMessageCategories` — `server/p1_activity.js` |
| | model_1 generate~ | `generateGroupDiscussionSummaries` — `server/p1_activity.js` |
| | tool_3 compose | `composeLiveMetrics` — `server/p1_activity.js` |
| 2 Organize Conversation Topics | model_2 translate | `embedConversations` — `server/p2_topics.js` |
| | tool_2 assign | `clusterConversations` (k-means + silhouette) — `server/p2_topics.js` |
| | model_1 generate~ | `summarizeClusters` — `server/p2_topics.js` |
| | tool_3 match | `matchTopics` — `server/p2_topics.js` |
| 3 Explore Collaborative Learning Analytics | tool_3 translate → dashboard | `renderDashboard` — `public/app.js` |
| | human specify view_mode | view tabs → `setViewMode` — `public/app.js` |
| | tool_3 translate → dashboard_view | `renderDashboardView` — `public/app.js` |
| | human select focus | click / brush → `setFocus` — `public/app.js` |
| | tool_3 translate → focused_dashboard | `renderFocusedDashboard` — `public/app.js` |
| 4 Suggest Notifications from Instructor Interactions | human select interaction_focus | `focusToInteraction`, info-table expand → `sendInteraction` — `public/app.js` |
| | tool_3 compose | `composeInteractionSuggestions` — `server/p4_interaction.js` |
| 5 Recommend Notifications from Historical Activity | tool_3 compose | `composeStudentHistories` — `server/p5_history.js` |
| | model_1 evaluate~ (identify) | `identifyIssues` — `server/p5_history.js` |
| | model_1 evaluate~ (rank) | `rankIssues` — `server/p5_history.js` |
| | tool_3 select | `selectTopIssues` — `server/p5_history.js` |
| | model_1 generate~ | `summarizeCommonIssues` — `server/p5_history.js` |
| | model_1 assign | `assignIssueAttributes` — `server/p5_history.js` |
| | tool_3 compose | `composeHistoricSuggestions` — `server/p5_history.js` |
| 6 Customize and Activate Suggested Notifications | human select | "Customize & activate" on a suggestion card — `public/app.js` |
| | human modify | notification editor (`openEditor`, `readConfig`) — `public/app.js` |
| | tool_3 execute | `activateNotification(…, 'suggestion')` — `server/notifications.js` |
| 7 Create Notifications Manually | human specify | "+ create manually" → editor — `public/app.js` |
| | tool_3 execute | `activateNotification(…, 'manual')` — `server/notifications.js` |
| 8 Track Student Activity Attributes | tool_3 extract | `extractTrackerCounts` — `server/notifications.js` |
| | tool_3 translate | `renderTrackerCharts` (bar / over-time switch) — `public/app.js` |
| 9 Trigger Activity Alerts | tool_3 evaluate | `evaluateAlerts` — `server/notifications.js` |
| | tool_3 translate | `renderAlertNotifications` (flashing cards) — `public/app.js` |

Triggers: P1's test runner runs on every submission, its model steps run whenever uncategorised messages exist, and
compose runs every second. P2 runs when at least 3 conversation segments are new or changed (at most once a minute),
or on "re-run topic modeling". P5 runs on "Recommend from history". P8/P9 run every second.
