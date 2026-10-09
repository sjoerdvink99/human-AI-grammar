// The four processes of the design. Each exported function is one human-triggered step plus
// the automatic tool/model steps that follow it.
import { callModel } from './model.js';
import { APPS, LOCATIONS, CATEGORIES } from './device.js';
import { NUMERIC_FEATURES, LABELS, columnStats, categoricalRates } from './features.js';
import * as T from './tools.js';

const latest = (arr) => arr[arr.length - 1] ?? null;
const now = () => new Date().toISOString();
function fail(msg, status = 400) { const e = new Error(msg); e.status = status; throw e; }

// ---------------- model steps (all go through callModel) ----------------

const TRAIN_ROW_CAP = 400;

/** [model train] training_data -> overuse_model (formal logistic scoring model, validated). */
export async function modelTrain(rows) {
  if (!rows.some((r) => r.label === 'overuse') || !rows.some((r) => r.label === 'not_overuse')) fail('Training data needs both labels');
  const stats = columnStats(rows);
  const own = rows.filter((r) => r.source === 'me');
  const others = rows.filter((r) => r.source !== 'me');
  const sampleStep = Math.max(1, others.length / Math.max(1, TRAIN_ROW_CAP - own.length));
  const promptRows = [...own, ...others.filter((_, i) => Math.floor(i % sampleStep) === 0)].slice(0, Math.max(TRAIN_ROW_CAP, own.length));
  const raw = await callModel('train', { rows: process.env.MODEL_PROVIDER === 'local' ? rows : promptRows, stats, catRates: categoricalRates(rows) });
  return validateModel(raw, stats);
}

function num(v, lo, hi, dflt) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
}

export function validateModel(raw, stats) {
  if (!raw || typeof raw !== 'object') fail('Model training returned no model', 502);
  const nw = raw.numeric_weights ?? {};
  const cw = raw.categorical_weights ?? {};
  const missing = NUMERIC_FEATURES.filter((f) => !Number.isFinite(Number(nw[f])));
  if (missing.length === NUMERIC_FEATURES.length) fail('Model training returned no numeric weights', 502);
  return {
    kind: 'logistic',
    intercept: num(raw.intercept, -10, 10, 0),
    numeric_weights: Object.fromEntries(NUMERIC_FEATURES.map((f) => [f, num(nw[f], -4, 4, 0)])),
    categorical_weights: {
      app_category: Object.fromEntries(CATEGORIES.map((c) => [c, num(cw.app_category?.[c], -4, 4, 0)])),
      location: Object.fromEntries(LOCATIONS.map((c) => [c, num(cw.location?.[c], -4, 4, 0)])),
    },
    scaling: Object.fromEntries(NUMERIC_FEATURES.map((f) => [f, { mean: stats[f].mean, std: stats[f].std }])),
    threshold: num(raw.threshold, 0.2, 0.8, 0.5),
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 400) : '',
  };
}

/** [model assign] overuse_model + current_features -> overuse_prediction (validated). */
export async function modelAssign(model, features) {
  const { scaling, ...rest } = model;
  const raw = await callModel('assign', { model: { ...rest, scaling }, features });
  if (!LABELS.includes(raw?.label)) fail(`Model returned an invalid label: ${JSON.stringify(raw?.label)}`, 502);
  return { label: raw.label, probability: num(raw.probability, 0, 1, raw.label === 'overuse' ? 1 : 0) };
}

// ---------------- Process 1: set up and train ----------------

export function p1Select(state, apps) {
  if (!Array.isArray(apps) || apps.length === 0) fail('Select at least one app');
  const unknown = apps.filter((a) => !state.available_apps.includes(a));
  if (unknown.length) fail(`Unknown apps: ${unknown.join(', ')}`);
  state.monitored_apps = apps; // [human select]
  state.usage_context = T.tool1ExtractUsageContext(state.sim.log, apps); // [tool_1 extract]
  state.training_features = state.usage_context.map((r) => ({ session_id: r.session_id, ...T.tool2ExtractFeatures(r) })); // [tool_2 extract]
  state.label_prompt = T.tool4LabelPrompt(state.usage_context); // [tool_4 execute]
  state.overuse_labels = {};
  state.app_usage_history = [];
  state.retrospective_labels = {};
}

export function p1Label(state, sessionId, label) {
  if (!state.label_prompt?.session_ids.includes(sessionId)) fail('That session was not in the label prompt');
  if (label === null) delete state.overuse_labels[sessionId];
  else if (!LABELS.includes(label)) fail('Invalid label');
  else state.overuse_labels[sessionId] = label; // [human assign]
}

export function p1Compose(state) {
  const own = Object.entries(state.overuse_labels).map(([sid, label]) => {
    const { session_id, ...f } = state.training_features.find((r) => r.session_id === sid);
    return { ...f, label };
  });
  if (own.length === 0) fail('Label at least one session first');
  const rows = T.tool2Compose(own, state.other_users_data); // [tool_2 compose]
  state.training_data_versions = [{ version: 1, rows, created: now(), note: `${own.length} own labels + ${state.other_users_data.length} other users' rows` }];
  state.model_versions = [];
  state.rounds = [];
  return state.training_data_versions[0];
}

/** Runs [model train] in the background and records a new model version. */
export function startTraining(state, onDone) {
  if (state.jobs.train?.status === 'running') fail('Training already running', 409);
  const td = latest(state.training_data_versions);
  if (!td) fail('No training data');
  state.jobs.train = { status: 'running', training_data_version: td.version, started: now() };
  return modelTrain(td.rows)
    .then((model) => {
      state.model_versions.push({ version: state.model_versions.length + 1, model, training_data_version: td.version, created: now() });
      state.jobs.train = { status: 'done', finished: now() };
    })
    .catch((e) => { state.jobs.train = { status: 'error', error: e.message }; })
    .finally(() => onDone?.());
}

// ---------------- phone simulator (source of usage for tool_1) ----------------

export function simOpen(state, app) {
  const sim = state.sim;
  if (!APPS.some((a) => a.name === app)) fail('Unknown app');
  if ((sim.blocked[app] ?? -1) > sim.clock) fail(`${app} is blocked for ${sim.blocked[app] - sim.clock} more min`, 423);
  T.closeSession(sim);
  sim.open = { app, started: sim.clock, session_id: `live${sim.next_id++}` };
}
export function simClose(state) { T.closeSession(state.sim); }
export function simLocation(state, loc) {
  if (!LOCATIONS.includes(loc)) fail('Unknown location');
  state.sim.location = loc;
}
export function simAdvance(state, minutes) {
  const m = Math.round(Number(minutes));
  if (!(m > 0 && m <= 24 * 60)) fail('minutes must be 1..1440');
  state.sim.clock += m;
  return { check_due: checkDue(state) };
}

/** Trigger for process 2: a monitored app is open, a model exists, it is not snoozed, and no round is waiting. */
export function checkDue(state) {
  const sim = state.sim;
  if (!sim.open || !state.monitored_apps.includes(sim.open.app)) return false;
  if (!latest(state.model_versions)) return false;
  if ((sim.quiet_until[sim.open.app] ?? -1) > sim.clock) return false;
  if (state.rounds.some((r) => r.status === 'awaiting_feedback' || r.status === 'awaiting_response' || r.status === 'checking')) return false;
  return true;
}

// ---------------- Process 2: monitor, explain, intervene, learn ----------------

export async function p2Check(state) {
  const mv = latest(state.model_versions);
  if (!mv) fail('Train a model first');
  if (!state.sim.open) fail('Open an app on the phone first');
  if (!state.monitored_apps.includes(state.sim.open.app)) fail(`${state.sim.open.app} is not monitored`);
  if (state.rounds.some((r) => ['checking', 'awaiting_feedback', 'awaiting_response'].includes(r.status))) fail('A check is already in progress', 409);
  const td = latest(state.training_data_versions);
  const round = { id: state.rounds.length + 1, created: now(), status: 'checking', model_version: mv.version, training_data_version: td.version, details: {} };
  state.rounds.push(round);
  try {
    round.current_context = T.tool1ExtractCurrentContext(state.sim); // [tool_1 extract]
    round.current_features = T.tool2ExtractFeatures(round.current_context); // [tool_2 extract]
    round.overuse_prediction = await modelAssign(mv.model, round.current_features); // [model assign]
    round.feature_importances = T.tool3Evaluate(mv.model, round.current_features); // [tool_3 evaluate]
    round.explanations = T.tool3Translate(round.feature_importances, round.current_features, td.rows, round.overuse_prediction); // [tool_3 translate]
    if (round.overuse_prediction.label === 'overuse') {
      round.intervention = T.tool4Intervention(round.current_context, round.overuse_prediction, round.explanations); // [tool_4 execute]
      round.status = 'awaiting_feedback';
    } else {
      round.status = 'ok';
    }
  } catch (e) {
    round.status = 'error';
    round.error = e.message;
    throw e;
  }
  return round;
}

function getRound(state, id) {
  const r = state.rounds.find((x) => x.id === Number(id));
  if (!r) fail('Unknown round', 404);
  return r;
}

export function p2Feedback(state, roundId, feedback) {
  const r = getRound(state, roundId);
  if (r.status !== 'awaiting_feedback') fail('This round is not waiting for feedback');
  if (!LABELS.includes(feedback)) fail('Invalid feedback');
  r.feedback = feedback; // [human assign]
  r.status = 'awaiting_response';
}

const ACTIONS = ['close_app', 'snooze_5', 'continue'];
export function p2Respond(state, roundId, response, onTrained) {
  const r = getRound(state, roundId);
  if (r.status !== 'awaiting_response') fail('Give feedback first');
  if (!ACTIONS.includes(response?.action)) fail('Invalid action');
  r.user_response = { action: response.action, note: String(response.note ?? '').slice(0, 500), at: state.sim.clock }; // [human specify]
  r.app_access = T.tool4ExecuteResponse({ ...r.user_response, app: r.current_context.app }, state.sim); // [tool_4 execute]
  const prev = latest(state.training_data_versions);
  // [tool_2 compose]: the new row is tagged source "me"; earlier rows keep their source.
  const rows = T.tool2Compose([{ ...r.current_features, label: r.feedback }], prev.rows);
  const td = { version: prev.version + 1, rows, created: now(), note: `+1 row from round ${r.id} (${r.feedback})` };
  state.training_data_versions.push(td);
  r.training_data_version_after = td.version;
  r.status = 'done';
  startTraining(state, onTrained).catch(() => {}); // [model train] -> back to the monitoring state
  return r;
}

// ---------------- Process 3: why? ----------------

export function p3Detail(state, roundId, feature) {
  const r = getRound(state, roundId);
  if (!r.intervention) fail('This round has no intervention');
  const exp = r.explanations.find((e) => e.feature === feature); // [human select] -> detail_request
  if (!exp) fail('That feature is not one of the explanations');
  r.details[feature] = T.tool4ExplanationDetails(exp); // [tool_4 extract]
  return r.details[feature];
}

// ---------------- Process 4: retrospective labelling ----------------

export function p4Extract(state) {
  if (!state.usage_context.length) fail('Select monitored apps first (Setup)');
  state.app_usage_history = T.tool4AppUsageHistory(state.usage_context); // [tool_4 extract]
  return state.app_usage_history;
}

export function p4Label(state, id, label) {
  if (!state.app_usage_history.some((h) => h.id === id)) fail('Unknown history record');
  if (label === null) delete state.retrospective_labels[id];
  else if (!LABELS.includes(label)) fail('Invalid label');
  else state.retrospective_labels[id] = label; // [human assign]
}
