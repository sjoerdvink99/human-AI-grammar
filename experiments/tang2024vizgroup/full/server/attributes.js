// Catalog of live_metrics columns. Shared by the dashboard, notification criteria, trackers and alerts,
// and used to constrain issue_attributes produced by model_1.

export const COLLAB_CATEGORIES = [
  'help request',
  'explanation',
  'debugging discussion',
  'task coordination',
  'acknowledgement',
  'off-topic',
];

export const ATTRIBUTES = {
  student: [
    { key: 'progress', label: 'Overall progress', type: 'numeric', min: 0, max: 1, bins: [0, 0.25, 0.5, 0.75, 1.0001], desc: 'fraction of all unit tests passed' },
    { key: 'exercise_progress', label: 'Current exercise progress', type: 'numeric', min: 0, max: 1, bins: [0, 0.25, 0.5, 0.75, 1.0001], desc: 'fraction of tests passed on the current exercise' },
    { key: 'current_exercise', label: 'Current exercise', type: 'categorical', desc: 'first exercise not yet fully passed' },
    { key: 'code_issue', label: 'Code issue', type: 'categorical', desc: 'first failing unit test of the latest submission on the current exercise' },
    { key: 'failing_tests', label: 'Failing tests', type: 'numeric', min: 0, max: 4, bins: [0, 1, 2, 3, 4, 5], desc: 'number of failing tests on the latest submission' },
    { key: 'attempts_on_exercise', label: 'Attempts on exercise', type: 'numeric', min: 0, max: 10, bins: [0, 1, 3, 5, 8, 1000], desc: 'submissions made on the current exercise' },
    { key: 'submissions', label: 'Submissions', type: 'numeric', min: 0, max: 30, bins: [0, 5, 10, 20, 1000], desc: 'total code submissions' },
    { key: 'minutes_since_submission', label: 'Minutes since last submission', type: 'numeric', min: 0, max: 30, bins: [0, 2, 5, 10, 20, 100000], desc: 'session minutes since the last submission' },
    { key: 'messages_recent', label: 'Messages (last 5 min)', type: 'numeric', min: 0, max: 10, bins: [0, 1, 3, 6, 1000], desc: 'chat messages sent in the last 5 session minutes' },
    { key: 'messages_total', label: 'Messages total', type: 'numeric', min: 0, max: 40, bins: [0, 5, 10, 20, 1000], desc: 'chat messages sent in the session' },
    { key: 'dominant_category', label: 'Dominant message category', type: 'categorical', desc: 'most frequent collaboration category of recent messages' },
    { key: 'help_requests', label: 'Help requests', type: 'numeric', min: 0, max: 10, bins: [0, 1, 3, 6, 1000], desc: 'messages categorised as help request' },
    { key: 'idle_minutes', label: 'Idle minutes', type: 'numeric', min: 0, max: 30, bins: [0, 2, 5, 10, 20, 100000], desc: 'session minutes since any submission or message' },
  ],
  group: [
    { key: 'avg_progress', label: 'Average progress', type: 'numeric', min: 0, max: 1, bins: [0, 0.25, 0.5, 0.75, 1.0001], desc: 'mean progress of members' },
    { key: 'min_progress', label: 'Lowest member progress', type: 'numeric', min: 0, max: 1, bins: [0, 0.25, 0.5, 0.75, 1.0001], desc: 'progress of the furthest-behind member' },
    { key: 'progress_gap', label: 'Progress gap', type: 'numeric', min: 0, max: 1, bins: [0, 0.25, 0.5, 0.75, 1.0001], desc: 'max minus min member progress' },
    { key: 'messages_recent', label: 'Messages (last 5 min)', type: 'numeric', min: 0, max: 20, bins: [0, 1, 4, 8, 1000], desc: 'group chat messages in the last 5 session minutes' },
    { key: 'participating_members', label: 'Participating members', type: 'numeric', min: 0, max: 3, bins: [0, 1, 2, 3, 4], desc: 'distinct members who chatted in the last 5 session minutes' },
    { key: 'topic', label: 'Conversation topic', type: 'categorical', desc: 'topic of the group\'s latest conversation (from topic modeling)' },
    { key: 'dominant_category', label: 'Dominant message category', type: 'categorical', desc: 'most frequent collaboration category of recent messages' },
    { key: 'off_topic_ratio', label: 'Off-topic ratio', type: 'numeric', min: 0, max: 1, bins: [0, 0.25, 0.5, 0.75, 1.0001], desc: 'share of recent messages categorised off-topic' },
    { key: 'struggling_members', label: 'Struggling members', type: 'numeric', min: 0, max: 3, bins: [0, 1, 2, 3, 4], desc: 'members with ≥3 attempts and <50% on their current exercise' },
    { key: 'help_requests', label: 'Help requests', type: 'numeric', min: 0, max: 10, bins: [0, 1, 3, 6, 1000], desc: 'help-request messages in the last 5 session minutes' },
  ],
};

export const OPS = ['<', '<=', '>', '>=', '==', '!='];

export const attrDef = (scope, key) => ATTRIBUTES[scope]?.find((a) => a.key === key);

export function testCondition(row, { attribute, op, value }) {
  const v = row[attribute];
  if (v === undefined || v === null) return false;
  switch (op) {
    case '<': return Number(v) < Number(value);
    case '<=': return Number(v) <= Number(value);
    case '>': return Number(v) > Number(value);
    case '>=': return Number(v) >= Number(value);
    case '==': return String(v) === String(value);
    case '!=': return String(v) !== String(value);
    default: return false;
  }
}

export const matchesAll = (row, conditions = []) => conditions.every((c) => testCondition(row, c));
