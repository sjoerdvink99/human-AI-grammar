// Server-side state. Hidden code (general_hidden_code, context_hidden_code, write_hidden_code,
// hidden_fixed_code) lives only here and is never sent to the browser.
import { appendFileSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const threads = new Map(); // threadId -> general_thread record
const sessions = new Map(); // sessionId -> { pendingFeedback: Set<responseId> }
const responses = new Map(); // responseId -> { sessionId, threadId, kind }

export function newThread({ version, mode, studentMessage, context = {} }) {
  const thread = {
    id: randomUUID(),
    version,
    mode,
    messages: [{ role: 'student', content: studentMessage }],
    context, // { code?, hidden_code?, answer? }
    createdAt: new Date().toISOString(),
  };
  threads.set(thread.id, thread);
  return thread;
}

export const getThread = (id) => threads.get(id);

/** tool_1 compose: append an answer to the thread record (general_thread_v2_1 -> general_thread_v2_1/2). */
export function appendToThread(thread, role, content) {
  thread.messages.push({ role, content });
  return thread;
}

const session = (sid) => {
  if (!sessions.has(sid)) sessions.set(sid, { pendingFeedback: new Set() });
  return sessions.get(sid);
};

/** Register a student-visible response; V2 responses require usefulness feedback (process 14). */
export function registerResponse(sessionId, { threadId = null, kind, requireFeedback }) {
  const id = randomUUID();
  responses.set(id, { sessionId, threadId, kind });
  if (requireFeedback) session(sessionId).pendingFeedback.add(id);
  return id;
}

export const pendingFeedback = (sid) => [...session(sid).pendingFeedback];

const FEEDBACK_FILE = new URL('../data/feedback.jsonl', import.meta.url);

/** Process 14: human evaluate -> usefulness_feedback record. */
export function recordFeedback(sessionId, { responseId, rating, reason }) {
  const r = responses.get(responseId);
  if (!r || r.sessionId !== sessionId) throw Object.assign(new Error('Unknown response'), { status: 404 });
  const n = Number(rating);
  if (!Number.isInteger(n) || n < 1 || n > 5) throw Object.assign(new Error('Rating must be an integer 1–5'), { status: 400 });
  const usefulness_feedback = {
    responseId, threadId: r.threadId, kind: r.kind, rating: n,
    reason: String(reason || '').slice(0, 2000), at: new Date().toISOString(),
  };
  if (!process.env.NO_FEEDBACK_FILE) {
    mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
    appendFileSync(FEEDBACK_FILE, JSON.stringify(usefulness_feedback) + '\n');
  }
  session(sessionId).pendingFeedback.delete(responseId);
  return usefulness_feedback;
}
