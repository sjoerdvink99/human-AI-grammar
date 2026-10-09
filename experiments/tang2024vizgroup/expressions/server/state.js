// Application state: one field per representation in design.json (identifier without version).
import { GROUPS, STUDENTS } from './sim.js';
import { EXERCISES } from './exercises.js';

export const MESSAGE_CATEGORIES = [
  'question', 'help_offer', 'debugging', 'code_discussion', 'coordination', 'social', 'off_topic', 'frustration',
];

// Metric columns of live_metrics usable in notifications. dir: which direction is concerning.
export const METRICS = {
  submissions: { label: 'submissions', dir: 'high', default: 6 },
  solved: { label: 'exercises solved', dir: 'low', default: 1 },
  failedSubmissions: { label: 'failed submissions', dir: 'high', default: 3 },
  sameErrorStreak: { label: 'same-error streak', dir: 'high', default: 3 },
  passRate: { label: 'latest pass rate', dir: 'low', default: 0.5 },
  minutesSinceLastSubmission: { label: 'min since last submission', dir: 'high', default: 10 },
  minutesIdle: { label: 'min idle', dir: 'high', default: 8 },
  messages: { label: 'messages', dir: 'low', default: 1 },
  questions: { label: 'questions asked', dir: 'high', default: 3 },
  helpOffers: { label: 'help offered', dir: 'high', default: 3 },
  frustration: { label: 'frustration messages', dir: 'high', default: 1 },
  offTopic: { label: 'off-topic messages', dir: 'high', default: 2 },
};

export function createState() {
  return {
    meta: { groups: GROUPS, students: STUDENTS, exercises: EXERCISES.map(({ tests, ...e }) => ({ ...e, tests: tests.map((t) => t.name) })), categories: MESSAGE_CATEGORIES, metrics: METRICS },
    clock: { t: 0, playing: false, speed: 0.5, end: 50 },
    // process 1
    code_submissions: [],
    chat_messages: [],
    test_results: [],
    message_categories: [], // {messageId, category}
    group_discussion_summaries: [], // {groupId, summary, t, basedOn}
    live_metrics: { columns: [], rows: [] },
    // process 2
    conversation_embeddings: [], // {messageId, vector}
    topic_clusters: [], // {messageId, cluster}
    cluster_summaries: [], // {cluster, topic, summary, size}
    conversation_topics: [], // {messageId, groupId, studentId, topic}
    // process 4
    interaction_focus: null,
    interaction_suggestions: [],
    // process 5
    student_histories: [],
    identified_issues: [],
    ranked_issues: [],
    top_issues: [],
    common_issue_summary: null,
    issue_attributes: [],
    historic_suggestions: [],
    // process 6/7
    active_notifications: [],
    manual_notifications: [],
    // process 8/9
    tracker_counts: { notificationIds: [], rows: [] }, // rows: {t, counts:{id:n}, students:{id:[...]}}
    alert_matches: [], // {id, notificationId, studentId, t, value, context}
    // generative step status, for loading / error states in the UI
    status: {},
  };
}

export function setStatus(state, key, status, error) {
  state.status[key] = { status, error: error ? String(error.message || error) : undefined, at: Date.now() };
}
