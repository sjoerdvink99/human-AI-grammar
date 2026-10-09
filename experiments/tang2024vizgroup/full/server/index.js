// tool_3 — web-based visualization and notification system: HTTP server, live loop and API.
import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createState, advanceClock, now, uid, MIN } from './state.js';
import { createSimulator } from './simulator.js';
import { EXERCISES, exerciseById } from './exercises.js';
import { ATTRIBUTES, COLLAB_CATEGORIES, OPS } from './attributes.js';
import { runUnitTests, composeLiveMetrics, runAnalysisCycle, generateGroupDiscussionSummaries } from './p1_activity.js';
import { runTopicModeling, segmentConversations, DEFAULT_TOPIC_CATEGORIES, EMBEDDING_DIMENSIONS } from './p2_topics.js';
import { normalizeFocus, composeInteractionSuggestions } from './p4_interaction.js';
import { runHistoricRecommendation } from './p5_history.js';
import { activateNotification, removeNotification, extractTrackerCounts, evaluateAlerts, validateNotification } from './notifications.js';
import { recentModelJobs, MODEL_ROLES } from './llm.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3000);
const SNAPSHOT_EVERY = 30 * 1000; // session-ms between metric snapshots (student histories)
const TOPICS_MIN_REAL_INTERVAL = 60 * 1000;

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const state = createState();
state.topic_categories = DEFAULT_TOPIC_CATEGORIES.map((c) => ({ ...c }));
const sim = createSimulator(Number(process.env.SIM_SEED || 42));
sim.setup(state);

async function ingestSubmission(sub) {
  state.code_submissions.push(sub);
  const result = await runUnitTests(sub); // P1 tool_1 execute
  state.test_results.push(result);
  return result;
}

function snapshotMetrics() {
  state.live_metrics = composeLiveMetrics(state); // P1 tool_3 compose
  const last = state.metrics_history[state.metrics_history.length - 1];
  if (!last || state.live_metrics.time - last.time >= SNAPSHOT_EVERY) {
    state.metrics_history.push(state.live_metrics);
    if (state.metrics_history.length > 400) state.metrics_history.shift();
  }
}

// Fast-forward the first minutes of the class so the dashboard has data at start.
async function warmUp(minutes) {
  const step = 10 * 1000;
  for (let t = 0; t < minutes * MIN; t += step) {
    state.clock.sessionMs += step;
    const { submissions, messages } = sim.tick(state, step, now(state));
    state.chat_messages.push(...messages);
    await Promise.all(submissions.map(ingestSubmission));
    snapshotMetrics();
  }
  state.clock.lastReal = Date.now();
}

let lastTopicsReal = 0;
async function tick() {
  const before = now(state);
  advanceClock(state);
  const dt = now(state) - before;
  if (state.clock.running && dt > 0) {
    const { submissions, messages } = sim.tick(state, dt, now(state));
    state.chat_messages.push(...messages);
    submissions.forEach((s) => ingestSubmission(s).catch((e) => log('test run failed', e.message)));
  }
  snapshotMetrics();
  // P1 model steps whenever there are uncategorised messages
  runAnalysisCycle(state, log);
  // P2 when enough conversation segments are new or changed
  const segs = segmentConversations(state);
  const stale = segs.filter((c) => state.conversation_embeddings[c.id]?.messageCount !== c.messageIds.length).length;
  if (stale >= 3 && Date.now() - lastTopicsReal > TOPICS_MIN_REAL_INTERVAL && state.topics_run?.status !== 'running') {
    lastTopicsReal = Date.now();
    runTopicModeling(state, log);
  }
  // P8 / P9
  state.tracker_counts = extractTrackerCounts(state);
  state.alert_matches = evaluateAlerts(state);
  broadcast();
}

// ---------------------------------------------------------------------------------------------------
function publicState() {
  const rec = state.recommendation && { ...state.recommendation, student_histories: state.recommendation.student_histories?.length };
  return {
    clock: { minutes: +(now(state) / MIN).toFixed(2), speed: state.clock.speed, running: state.clock.running },
    students: state.students,
    groups: state.groups,
    chat_messages: state.chat_messages.slice(-600),
    message_categories: state.message_categories,
    group_discussion_summaries: state.group_discussion_summaries,
    live_metrics: state.live_metrics,
    conversations: state.conversations,
    topic_clusters: state.topic_clusters,
    cluster_summaries: state.cluster_summaries,
    conversation_topics: state.conversation_topics,
    topic_categories: state.topic_categories.map((c) => c.name),
    projection: state.projection || {},
    topics_run: state.topics_run,
    recommendation: rec,
    historic_suggestions: state.historic_suggestions,
    active_notifications: state.active_notifications,
    manual_notifications: state.manual_notifications,
    tracker_counts: state.tracker_counts,
    alert_matches: state.alert_matches,
    analysis: state.analysis,
    model_jobs: recentModelJobs(),
    counts: { submissions: state.code_submissions.length, messages: state.chat_messages.length },
  };
}

const clients = new Set();
function broadcast() {
  if (!clients.size) return;
  const data = `event: state\ndata: ${JSON.stringify(publicState())}\n\n`;
  for (const res of clients) res.write(data);
}

const app = express();
app.use(express.json({ limit: '200kb' }));
app.use(express.static(join(ROOT, 'public')));
app.use('/vendor/d3', express.static(join(ROOT, 'node_modules/d3/dist')));

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(e.status || 500).json({ error: String(e.message || e) }));

app.get('/api/meta', (req, res) => res.json({
  attributes: ATTRIBUTES, ops: OPS, categories: COLLAB_CATEGORIES, embeddingDimensions: EMBEDDING_DIMENSIONS,
  exercises: EXERCISES.map(({ variants, ...e }) => e),
  models: Object.fromEntries(Object.entries(MODEL_ROLES).map(([k, v]) => [k, { description: v.description, model: v.model }])),
  provider: process.env.MODEL_PROVIDER || 'claude-cli',
}));
app.get('/api/state', (req, res) => res.json(publicState()));
app.get('/api/events', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  clients.add(res);
  res.write(`event: state\ndata: ${JSON.stringify(publicState())}\n\n`);
  req.on('close', () => clients.delete(res));
});
app.get('/api/export', (req, res) => res.json(state));

app.post('/api/sim', (req, res) => {
  if (typeof req.body.running === 'boolean') { advanceClock(state); state.clock.running = req.body.running; }
  if (Number(req.body.speed) > 0) state.clock.speed = Math.min(60, Number(req.body.speed));
  res.json(state.clock);
});

// P3 detail data for the focused dashboard
app.get('/api/entity/:scope/:id', (req, res) => {
  const { scope, id } = req.params;
  const isGroup = scope === 'group';
  const memberIds = isGroup ? state.groups.find((g) => g.id === id)?.members || [] : [id];
  const history = state.metrics_history.concat([state.live_metrics]).map((s) => {
    const row = (isGroup ? s.groups : s.students).find((r) => r.id === id);
    return row && { time: s.time, ...row };
  }).filter(Boolean);
  const tests = state.test_results.filter((t) => memberIds.includes(t.studentId));
  const latestCode = !isGroup ? [...state.code_submissions].reverse().find((s) => s.studentId === id) : null;
  res.json({ history, tests: tests.slice(-30), latestCode });
});

// P4 human select -> tool_3 compose
app.post('/api/interaction', wrap((req, res) => {
  const focus = normalizeFocus(req.body);
  state.interaction_focus = focus;
  state.interaction_suggestions = composeInteractionSuggestions(focus, state.live_metrics);
  res.json({ interaction_focus: focus, interaction_suggestions: state.interaction_suggestions });
}));

// P5 trigger
app.post('/api/recommend', wrap(async (req, res) => {
  const scope = req.body.scope === 'group' ? 'group' : 'student';
  runHistoricRecommendation(state, scope, log).then(broadcast);
  res.status(202).json({ started: true });
}));

// P2 manual trigger
app.post('/api/topics/run', wrap(async (req, res) => {
  lastTopicsReal = Date.now();
  runTopicModeling(state, log).then(broadcast);
  res.status(202).json({ started: true });
}));

// P1 regenerate a single group summary (generative output, human may request a new one)
app.post('/api/groups/:id/summary', wrap(async (req, res) => {
  const out = await generateGroupDiscussionSummaries([req.params.id], state);
  for (const [gid, text] of Object.entries(out)) state.group_discussion_summaries[gid] = { text, time: now(state) };
  res.json(out);
}));

// P6 / P7 tool_3 execute
app.post('/api/notifications/validate', wrap((req, res) => res.json(validateNotification(req.body))));
app.post('/api/notifications', wrap((req, res) => {
  const origin = req.body.origin === 'manual' ? 'manual' : 'suggestion';
  const n = activateNotification(state, req.body.config || {}, origin);
  state.tracker_counts = extractTrackerCounts(state);
  state.alert_matches = evaluateAlerts(state);
  broadcast();
  res.json(n);
}));
app.delete('/api/notifications/:id', (req, res) => { removeNotification(state, req.params.id); broadcast(); res.json({ ok: true }); });
app.post('/api/notifications/:id/ack', (req, res) => {
  const m = state.alert_matches[req.params.id];
  if (m) { m.ackSignature = m.signature; m.acknowledged = true; }
  broadcast();
  res.json({ ok: true });
});

// Student client (real students can join the simulated class)
app.post('/api/student/join', wrap((req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 30);
  const group = state.groups.find((g) => g.id === req.body.groupId);
  if (!name || !group) throw Object.assign(new Error('name and a valid group are required'), { status: 400 });
  const id = uid('rs');
  state.students.push({ id, name, groupId: group.id, simulated: false, persona: 'real' });
  group.members.push(id);
  res.json({ id, name, groupId: group.id });
}));
app.get('/api/student/groups', (req, res) => res.json(state.groups.map((g) => ({ id: g.id, name: g.name }))));
app.post('/api/student/submit', wrap(async (req, res) => {
  const stu = state.students.find((s) => s.id === req.body.studentId);
  if (!stu || !exerciseById(req.body.exerciseId)) throw Object.assign(new Error('unknown student or exercise'), { status: 400 });
  const code = String(req.body.code || '').slice(0, 20000);
  const result = await ingestSubmission({ id: uid('sub'), studentId: stu.id, groupId: stu.groupId, exerciseId: req.body.exerciseId, code, time: now(state) });
  res.json(result);
}));
app.post('/api/student/chat', wrap((req, res) => {
  const stu = state.students.find((s) => s.id === req.body.studentId);
  const text = String(req.body.text || '').trim().slice(0, 500);
  if (!stu || !text) throw Object.assign(new Error('unknown student or empty message'), { status: 400 });
  const m = { id: uid('m'), groupId: stu.groupId, studentId: stu.id, text, time: now(state) };
  state.chat_messages.push(m);
  res.json(m);
}));
app.get('/api/student/:id/chat', (req, res) => {
  const stu = state.students.find((s) => s.id === req.params.id);
  if (!stu) return res.status(404).json({ error: 'unknown student' });
  const name = (id) => state.students.find((s) => s.id === id)?.name;
  res.json(state.chat_messages.filter((m) => m.groupId === stu.groupId).slice(-50).map((m) => ({ ...m, from: name(m.studentId) })));
});

const warm = Number(process.env.WARMUP_MINUTES ?? 8);
log(`warming up ${warm} session minutes of simulated class…`);
await warmUp(warm);
snapshotMetrics();
app.listen(PORT, () => log(`System X running at http://localhost:${PORT}  (student client: /student.html, provider: ${process.env.MODEL_PROVIDER || 'claude-cli'})`));
setInterval(() => tick().catch((e) => log('tick error', e)), 1000);
