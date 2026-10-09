# System X — live class monitor

![Screenshot of the rebuilt app](screenshot.webp)

A live instructor dashboard for a collaborative programming class, built from `design.json`
(Human-AI grammar, 9 processes). Students in groups submit code, which runs against unit tests, and
they chat with their group. The instructor sees AI summaries and conversation topics on a live
dashboard. They can focus on regions of it, get notification suggestions from what they select and
from an AI analysis of student histories, and configure the trackers and alerts that fire on live
metrics.

## Run

```bash
npm start            # http://localhost:5173 — model steps call the local Claude Code CLI
npm run start:mock   # same app, deterministic offline model provider
npm test             # end-to-end pipeline tests (mock provider)
npm run check        # syntax check all sources
```

The app has no npm dependencies and needs Node ≥ 20. For model steps it needs `claude` on the PATH.
Each step runs `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE`
removed from the environment, and sends the prompt on stdin.

| env var | default | meaning |
|---|---|---|
| `LLM_PROVIDER` | `claude` | `claude` or `mock` (`server/llm.js` → `callModel`, the single swap point) |
| `LLM_MODEL`, `LLM_MODEL_1`, `LLM_MODEL_2` | `sonnet` | model per role (`model_1` = text model, `model_2` = embedding role) |
| `LLM_CONCURRENCY` | 3 | parallel CLI calls |
| `PORT` | 5173 | HTTP port |

Press ▶ to replay the simulated class (12 students in 4 groups, 50 minutes), or ⏭ to jump to the
end. Open `/student.html` to add your own chat messages and code submissions.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `[tool_1 execute]` code_submissions → test_results | `executeSubmissions` server/process1.js, `runTests` server/exercises.js |
| 1 | `[model_1 assign]` → message_categories | `assignMessageCategories` server/process1.js |
| 1 | `[model_1 generate]~` → group_discussion_summaries | `generateGroupSummaries` server/process1.js |
| 1 | `[tool_3 compose]` → live_metrics | `composeLiveMetrics` server/process1.js |
| 2 | `[model_2 translate]` → conversation_embeddings | `embedMessages` server/process2.js |
| 2 | `[tool_2 assign]` → topic_clusters | `clusterEmbeddings` (k-means) server/process2.js |
| 2 | `[model_1 generate]~` → cluster_summaries | `summarizeClusters` server/process2.js |
| 2 | `[tool_3 match]` → conversation_topics | `matchTopics` server/process2.js |
| 3 | `[tool_3 translate]` → dashboard / dashboard_view / focused_dashboard | `renderDashboard`, `renderFocused` public/dashboard.js |
| 3 | `[human specify]` view_mode | Groups/Students/Topics toggle, public/app.js |
| 3 | `[human select]` focus (spatial) | click or drag-brush on the dashboard, `entitiesInRect` public/app.js |
| 4 | `[human select]` interaction_focus | metric chips / focused-table cells, `selectInteraction` public/app.js |
| 4 | `[tool_3 compose]` → interaction_suggestions | `composeInteractionSuggestions` server/suggestions.js |
| 5 | `[tool_3 compose]` → student_histories | `composeStudentHistories` server/process5.js |
| 5 | `[model_1 evaluate]~` → identified_issues | `identifyIssues` server/process5.js |
| 5 | `[model_1 evaluate]~` → ranked_issues | `rankIssues` server/process5.js |
| 5 | `[tool_3 select]` → top_issues | `selectTopIssues` server/process5.js |
| 5 | `[model_1 generate]~` → common_issue_summary | `summarizeCommonIssues` server/process5.js |
| 5 | `[model_1 assign]` → issue_attributes | `assignIssueAttributes` server/process5.js |
| 5 | `[tool_3 compose]` → historic_suggestions | `composeHistoricSuggestions` server/suggestions.js |
| 6 | `[human select]` / `[human modify]` | suggestion list + `configForm` editor, public/app.js |
| 6 | `[tool_3 execute]` → active_notifications | `activateNotification` server/notifications.js |
| 7 | `[human specify]` manual configuration | “+ New notification” modal, public/app.js |
| 7 | `[tool_3 execute]` → manual_notifications | `createManualNotification` server/notifications.js |
| 8 | `[tool_3 extract]` → tracker_counts | `extractTrackerCounts` server/notifications.js |
| 8 | `[tool_3 translate]` → tracker_charts | `renderTrackers` / `trackerChart` public/trackers.js |
| 9 | `[tool_3 evaluate]` → alert_matches | `evaluateAlerts` server/notifications.js |
| 9 | `[tool_3 translate]` → alert_notifications | toasts + alert log, `renderAlertsTab` public/app.js |

Triggers are in `server/engine.js`:
- Process 1 runs on every new event. Model steps are queued, with at most one call in flight per step.
- Process 2 runs after every 12 new messages, or from the “Recluster topics” button.
- Process 5 runs on demand.
- Processes 8 and 9 run on every metrics update.

See `PLAN.md` for the representation tables and `NOTES.md` for the decisions the design left open.
