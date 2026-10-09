# PLAN — System X

The design has no goal, description, representation descriptions, references or images. From the
identifiers (code submissions + test results + group chat + live metrics + dashboard + notifications,
trackers, alerts) I infer: **a live instructor dashboard for a collaborative programming class**.
Students work in small groups on programming exercises, submit code (run against unit tests) and chat
with their group. The instructor watches a live dashboard, gets AI summaries/topics/issue analyses,
and configures notifications (trackers + alerts) that fire on live metrics.

Default taken for every open question (no confirmation wait, per instructions).

## Stack

- Node 20, **zero npm dependencies**: `node:http` server, Server-Sent Events for live updates,
  `node:vm` to execute student code, `node:test` for tests.
- Frontend: one static page, vanilla JS modules, hand-drawn SVG charts.
- Model provider: one function `callModel()` in `server/llm.js`; default provider spawns
  `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from env.
  `LLM_PROVIDER=mock` gives a deterministic offline provider (used by tests).
- Data source: a deterministic classroom **replay simulator** (seeded events: 4 groups × 3 students,
  3 exercises, ~50 simulated minutes) with play/pause/speed, plus a `/student.html` page and
  `POST /api/events` so real submissions and messages can be added. The simulator is the input
  origin of `code_submissions` and `chat_messages`, not a transformation.
- Persistence: in memory (state snapshot downloadable as JSON at `/api/state`).

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| code_submissions | `CodeSubmission[]` | {id, studentId, groupId, exerciseId, code, t} | server/state.js |
| chat_messages | `ChatMessage[]` | {id, studentId, groupId, text, t} | server/state.js |
| test_results | `TestResult[]` | {submissionId, studentId, groupId, exerciseId, passed, total, failures[{test, error}], t} | server/process1.js |
| message_categories | `{messageId, category}[]` | category ∈ question, help_offer, debugging, code_discussion, coordination, social, off_topic, frustration (validated enum) | server/process1.js |
| group_discussion_summaries | `{groupId, summary, t}[]` | 1–3 sentence summary of a group's chat | server/process1.js |
| live_metrics | table: one row per student | student, group, exercise, submissions, testsPassed/total, passRate, minutesSinceLastSubmission, minutesIdle, messages, questions, helpOffers, frustration, offTopic, sameErrorStreak | server/process1.js |
| conversation_embeddings | `{messageId, vector:number[16]}[]` | model scores each message on 16 fixed semantic axes (0–1) | server/process2.js |
| topic_clusters | `{messageId, cluster}[]` | k-means cluster id | server/process2.js |
| cluster_summaries | `{cluster, topic, summary}[]` | short topic label + sentence | server/process2.js |
| conversation_topics | `{messageId, groupId, topic}[]` | topic label matched back to each message | server/process2.js |
| dashboard | SVG/HTML view | group cards with student tiles, summaries, topics | public/dashboard.js |
| view_mode | `"groups" \| "students" \| "topics"` | toggle buttons | public/app.js |
| dashboard_view | view rendered in the chosen mode | | public/dashboard.js |
| focus | `{x,y,w,h, items[]}` | region of the view clicked/brushed by instructor | public/dashboard.js |
| focused_dashboard | detail panel for the focused region | | public/dashboard.js |
| interaction_focus | `{entityType, entityId, metric, value}` | a metric chip clicked in the view | public/app.js |
| interaction_suggestions | `NotificationSuggestion[]` | {id, source:"interaction", title, rationale, config} | server/suggestions.js |
| student_histories | `StudentHistory[]` | per-student timeline of submissions, results, messages, topics + metrics row | server/process5.js |
| identified_issues | `{studentId, issue, evidence, severity}[]` | model, per student | server/process5.js |
| ranked_issues | `{issue, students[], score, rationale}[]` | model merges + ranks | server/process5.js |
| top_issues | top 3 of ranked_issues | | server/process5.js |
| common_issue_summary | text | model summary of top issues | server/process5.js |
| issue_attributes | `{issue, attribute}[]` | attribute ∈ metric keys (validated enum) | server/process5.js |
| historic_suggestions | `NotificationSuggestion[]` | source:"historic" | server/suggestions.js |
| selected_suggestion | one suggestion | | public/app.js |
| notification_configuration / manual_notification_configuration | `NotificationConfig` | {name, kind:"alert"\|"tracker"\|"both", scope:"all"\|groupId\|studentId, metric, op, threshold} | public/app.js |
| active_notifications / manual_notifications | `Notification[]` | config + id, createdAt, origin | server/notifications.js |
| tracker_counts | table | per notification × time: number of matching students | server/notifications.js |
| tracker_charts | SVG sparkline per notification | | public/trackers.js |
| alert_matches | `{notificationId, studentId, t}[]` | newly matching students | server/notifications.js |
| alert_notifications | toasts + alert log | | public/app.js |

## Transformations

| # | actor op | implementation | file |
|---|---|---|---|
| P1 | tool_1 execute | `executeSubmissions()` — runs code in `vm` against exercise tests | server/process1.js, server/exercises.js |
| P1 | model_1 assign ~ | `assignMessageCategories()` (batched, enum-validated) | server/process1.js |
| P1 | model_1 generate ~ | `generateGroupSummaries()` (per changed group) | server/process1.js |
| P1 | tool_3 compose | `composeLiveMetrics()` | server/process1.js |
| P2 | model_2 translate | `embedMessages()` — separate prompt/config (16 axes) | server/process2.js |
| P2 | tool_2 assign | `clusterEmbeddings()` k-means | server/process2.js |
| P2 | model_1 generate ~ | `summarizeClusters()` | server/process2.js |
| P2 | tool_3 match | `matchTopics()` | server/process2.js |
| P3 | tool_3 translate ×3 | `renderDashboard(mode)`, `renderFocused(focus)` | public/dashboard.js |
| P3 | human specify / select | view-mode toggle; click/drag region | public/app.js |
| P4 | human select | click metric chip | public/dashboard.js |
| P4 | tool_3 compose | `composeInteractionSuggestions()` | server/suggestions.js |
| P5 | tool_3 compose | `composeStudentHistories()` | server/process5.js |
| P5 | model_1 evaluate ~ ×2 | `identifyIssues()`, `rankIssues()` | server/process5.js |
| P5 | tool_3 select | `selectTopIssues(k=3)` | server/process5.js |
| P5 | model_1 generate ~ / assign | `summarizeCommonIssues()`, `assignIssueAttributes()` | server/process5.js |
| P5 | tool_3 compose | `composeHistoricSuggestions()` | server/suggestions.js |
| P6 | human select / modify | suggestion list → editable config form | public/app.js |
| P6/P7 | tool_3 execute | `activateNotification()` | server/notifications.js |
| P7 | human specify | "New notification" form opened from the dashboard | public/app.js |
| P8 | tool_3 extract / translate | `extractTrackerCounts()` / sparkline rendering | server/notifications.js, public/trackers.js |
| P9 | tool_3 evaluate / translate | `evaluateAlerts()` / toasts | server/notifications.js, public/app.js |

## Triggers (design gives none; chosen)

- P1: on every new event batch — execute immediately; categorise new messages and re-summarise
  changed groups debounced (model calls queued, one in flight per kind); metrics recomposed on every change.
- P2: automatically after every 12 new messages, plus a "Recluster topics" button.
- P5: on demand ("Analyze student histories" button) — expensive, many model calls.
- P8/P9: after every live_metrics recomposition.

No images in the design. No steps added beyond the design (simulator is an input source).
