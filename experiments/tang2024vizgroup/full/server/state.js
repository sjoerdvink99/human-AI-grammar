// Application state, named after the design's identifiers (without version suffixes).

export const MIN = 60 * 1000;

export function createState() {
  return {
    // session clock: session time advances `speed` times faster than real time
    clock: { sessionMs: 0, speed: Number(process.env.SIM_SPEED || 6), running: true, lastReal: Date.now() },
    students: [], // {id, name, groupId, simulated, persona}
    groups: [], // {id, name, members:[studentId]}
    // process 1
    code_submissions: [],
    chat_messages: [],
    test_results: [],
    message_categories: {}, // messageId -> category
    group_discussion_summaries: {}, // groupId -> {text, time, upTo}
    live_metrics: { time: 0, students: [], groups: [] },
    metrics_history: [], // snapshots of live_metrics over time (source of student_histories)
    // process 2
    conversations: [], // {id, groupId, messageIds, start, end}
    conversation_embeddings: {}, // convId -> {vector, messageCount}
    topic_clusters: {}, // convId -> cluster index
    cluster_summaries: [], // {cluster, title, summary, conversationIds}
    conversation_topics: {}, // convId -> topic name
    topic_categories: [], // existing categories used by tool_3 match
    topics_run: null, // {time, status}
    // process 4
    interaction_focus: null,
    interaction_suggestions: [],
    // process 5
    recommendation: null, // {status, scope, student_histories, identified_issues, ranked_issues, top_issues, common_issue_summary, issue_attributes, error}
    historic_suggestions: [],
    // process 6/7
    active_notifications: [],
    manual_notifications: [],
    // process 8/9
    tracker_counts: {}, // notifId -> {current:[{value,count}], series:[{time, counts:{value:count}}]}
    alert_matches: {}, // notifId -> {fired, matches:[{entityId,name,since}], firedAt}
    analysis: { running: false, lastRun: null, error: null },
  };
}

export const now = (state) => state.clock.sessionMs;

export function advanceClock(state) {
  const real = Date.now();
  if (state.clock.running) state.clock.sessionMs += (real - state.clock.lastReal) * state.clock.speed;
  state.clock.lastReal = real;
}

let seq = 0;
export const uid = (prefix) => `${prefix}${(++seq).toString(36)}`;
