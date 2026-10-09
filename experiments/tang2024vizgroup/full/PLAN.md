# PLAN — System X (live classroom monitoring with suggested notifications)

Design: `design.json` (9 processes, no references, no images). Repository was empty.
Per the experiment instructions, this plan is not waiting for confirmation; the recommended defaults below are taken.

## Stack (recommended default, taken)

- **Backend**: Node 20 + Express (ES modules). One process holds the live classroom state in memory and runs all
  tool and model steps. Server-Sent Events push state to the instructor dashboard.
- **Frontend**: no build step; plain ES modules + D3 v7 (served from `node_modules`). Two pages:
  `index.html` (instructor dashboard, processes 3–9) and `student.html` (a student client to submit code and chat).
- **Model provider**: one function `callModel()` in `server/llm.js`. Default provider `claude-cli` spawns
  `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment.
  `MODEL_PROVIDER=mock` swaps in a deterministic provider used only by the tests.
  model_1 (LLM) and model_2 (embedding model) are two distinct roles/configurations of `callModel`.
- **Data source**: no real classroom is available, so a **classroom simulator** (`server/simulator.js`) produces
  code submissions and chat messages from 18 simulated students in 6 groups; real students can join via `student.html`.
  A session clock runs faster than real time (default 6×) so durations in alerts are observable.
- **Persistence**: in-memory per server run (session), with `/api/export` for a JSON dump.
- **Tests**: `node --test` over the deterministic tool steps and over model-output validation with the mock provider.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| code_submissions | `CodeSubmission[]` record | `{id, studentId, groupId, exerciseId, code, time}` | server/state.js |
| chat_messages | `ChatMessage[]` record | `{id, groupId, studentId, text, time}` | server/state.js |
| test_results | `TestResult[]` record | `{submissionId, studentId, exerciseId, time, results:[{test,pass,error}], passed, total}` | server/p1_activity.js |
| message_categories | `Map<messageId, Category>` categorical | one of 6 collaboration categories (enum enforced) | server/p1_activity.js |
| group_discussion_summaries | `{groupId: {text,time}}` language | 1–2 sentence summary per group | server/p1_activity.js |
| live_metrics | tabular `{time, students: Row[], groups: Row[]}` | columns from `server/attributes.js` | server/p1_activity.js |
| conversation_embeddings | `{conversationId: number[16]}` numeric | per conversation segment | server/p2_topics.js |
| topic_clusters | `{conversationId: clusterIdx}` categorical | k-means clusters | server/p2_topics.js |
| cluster_summaries | `[{cluster,title,summary}]` language | per cluster | server/p2_topics.js |
| conversation_topics | `{conversationId: topicName}` language label | matched to existing topic categories | server/p2_topics.js |
| dashboard / dashboard_view / focused_dashboard | visual | scatterplot + info table + detail panel | public/app.js |
| view_mode | `'group'|'structure'|'individual'` | view tabs | public/app.js |
| focus | spatial selection | clicked point ids or brushed region | public/app.js |
| interaction_focus | record `{source, scope, attributes, entityIds}` | what was clicked/brushed/expanded | public/app.js → server/p4_interaction.js |
| interaction_suggestions / historic_suggestions | `Notification[]` record | see notification format below | server/p4_interaction.js, server/p5_history.js |
| student_histories | `History[]` record | timeline of snapshots + tests + messages per student/group | server/p5_history.js |
| identified_issues / ranked_issues / top_issues | evaluation/selection records | `{entityId, issues[]}`, `{entityId, seriousness, rationale}` | server/p5_history.js |
| common_issue_summary | language | shared problem of top 5 | server/p5_history.js |
| issue_attributes | categorical[] | keys from the attribute catalog (enum enforced) | server/p5_history.js |
| selected_suggestion / notification_configuration / manual_notification_configuration | record | editor state | public/app.js |
| active_notifications / manual_notifications | `Notification[]` | activated configs | server/notifications.js |
| tracker_counts | tabular | per tracker: current counts per value + time series | server/notifications.js |
| tracker_charts | visual | bar / line charts | public/app.js |
| alert_matches | selection record[] | entities meeting an alert | server/notifications.js |
| alert_notifications | visual | flashing alert cards | public/app.js |

Notification format: `{id, kind:'tracker'|'alert', name, scope:'student'|'group', conditions:[{attribute, op, value}],
groupBy (tracker), chart:'bar'|'line' (tracker), trigger:{type:'count', minCount}|{type:'duration', minutes} (alert), source, rationale}`.

## Transformations

| process | step | function / component | file |
| --- | --- | --- | --- |
| 1 | tool_1 execute | `runUnitTests()` (sandboxed child process) | server/p1_activity.js, server/testRunner.js |
| 1 | model_1 assign | `assignMessageCategories()` | server/p1_activity.js |
| 1 | model_1 generate~ | `generateGroupDiscussionSummaries()` | server/p1_activity.js |
| 1 | tool_3 compose | `composeLiveMetrics()` | server/p1_activity.js |
| 2 | model_2 translate | `embedConversations()` | server/p2_topics.js |
| 2 | tool_2 assign | `clusterConversations()` (k-means + silhouette) | server/p2_topics.js |
| 2 | model_1 generate~ | `summarizeClusters()` | server/p2_topics.js |
| 2 | tool_3 match | `matchTopics()` | server/p2_topics.js |
| 3 | tool_3 translate | `renderDashboard()` | public/app.js |
| 3 | human specify | view tabs → `setViewMode()` | public/app.js |
| 3 | tool_3 translate | `renderDashboardView()` | public/app.js |
| 3 | human select | click / brush on scatterplot → `setFocus()` | public/app.js |
| 3 | tool_3 translate | `renderFocusedDashboard()` | public/app.js |
| 4 | human select | click point, brush region, expand issue/topic row → `interactionFocus` | public/app.js |
| 4 | tool_3 compose | `composeInteractionSuggestions()` | server/p4_interaction.js |
| 5 | tool_3 compose | `composeStudentHistories()` | server/p5_history.js |
| 5 | model_1 evaluate~ | `identifyIssues()` | server/p5_history.js |
| 5 | model_1 evaluate~ | `rankIssues()` | server/p5_history.js |
| 5 | tool_3 select | `selectTopIssues()` | server/p5_history.js |
| 5 | model_1 generate~ | `summarizeCommonIssues()` | server/p5_history.js |
| 5 | model_1 assign | `assignIssueAttributes()` | server/p5_history.js |
| 5 | tool_3 compose | `composeHistoricSuggestions()` | server/p5_history.js |
| 6 | human select | suggestion card "Customize" | public/app.js |
| 6 | human modify | notification editor | public/app.js |
| 6 | tool_3 execute | `activateNotification(config,'suggested')` | server/notifications.js |
| 7 | human specify | "New tracker / alert" editor | public/app.js |
| 7 | tool_3 execute | `activateNotification(config,'manual')` | server/notifications.js |
| 8 | tool_3 extract | `extractTrackerCounts()` | server/notifications.js |
| 8 | tool_3 translate | `renderTrackerCharts()` (bar/line toggle) | public/app.js |
| 9 | tool_3 evaluate | `evaluateAlerts()` | server/notifications.js |
| 9 | tool_3 translate | `renderAlertNotifications()` (flashing) | public/app.js |

## Triggers

- P1: tool_1 runs on every submission; model steps run in an analysis cycle whenever uncategorized messages exist
  and no cycle is in flight; compose runs every tick.
- P2: runs when ≥3 conversation segments are new/changed and none is in flight (at most every 60 s real time), or on the
  "Re-run topic modeling" button.
- P3/P4: on instructor interaction. P5: "Recommend from history" button (students or groups).
- P6/P7: editor. P8/P9: every tick against active notifications.

## Images

None in the design.

## Open choices (defaults taken)

Model `haiku` by default (`CLAUDE_MODEL` env to override) for latency; 6 collaboration categories; embedding as a
16-dimension semantic vector produced by model_2; k-means with silhouette-selected k; three-column layout.
