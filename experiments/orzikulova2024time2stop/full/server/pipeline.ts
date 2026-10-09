// The design's processes, step by step. Each function is annotated with the transformation it implements.
import { appById } from '../shared/apps.ts';
import type { CheckResult, ContextRecord, Feedback, Intervention, OveruseLabel, PublicState, UserResponse } from '../shared/types.ts';
import { classify, trainModel } from './model/classifier.ts';
import { PROVIDER } from './model/provider.ts';
import { getState, log, save, uid, DATA_DIR } from './store.ts';
import { composeTrainingData } from './tools/compose.ts';
import { buildExplanations, featureImportances } from './tools/explain.ts';
import { extractFeatures } from './tools/features.ts';
import { loadOtherUsersData } from './tools/otherUsers.ts';

export const LABELS_NEEDED = Number(process.env.LABELS_NEEDED ?? 10);
export const MIN_LABELS_TO_TRAIN = Number(process.env.MIN_LABELS_TO_TRAIN ?? 4);
const NIGHTLY_HOUR = 3;

const otherUsersData = loadOtherUsersData(DATA_DIR); // other_users_data_1
const inFlight = new Set<string>();

// ---------------- Process 1: Initialize personalized overuse model ----------------

/** [human select] available_apps → monitored_apps */
export function setMonitoredApps(apps: string[]): void {
  const s = getState();
  s.monitoredApps = apps.filter((a) => appById(a));
  if (s.phase === 'setup' && s.monitoredApps.length > 0) s.phase = 'labeling';
  log(`Monitored apps set: ${s.monitoredApps.join(', ') || '(none)'}`);
}

/** [tool_1 extract] sensing: log app sessions and context samples into usage_context. */
export function sense(ctx: ContextRecord): void {
  const s = getState();
  s.simNow = Math.max(s.simNow, ctx.simTime);
  s.usageContext.samples.push(ctx);
  if (s.usageContext.samples.length > 5000) s.usageContext.samples.splice(0, 1000);
  let session = s.usageContext.sessions.find((x) => x.id === ctx.sessionId);
  if (!session) {
    session = { id: ctx.sessionId, appId: ctx.appId, start: ctx.simTime, end: null, contextAtStart: ctx, featuresAtStart: null as never };
    s.usageContext.sessions.push(session);
    session.featuresAtStart = extractFeatures(ctx, s.usageContext.sessions);
  }
  save();
}

export function endSession(sessionId: string, simTime: number): void {
  const s = getState();
  const session = s.usageContext.sessions.find((x) => x.id === sessionId);
  if (session && session.end === null) session.end = Math.max(session.start, simTime);
  s.simNow = Math.max(s.simNow, simTime);
  s.pendingPrompts = s.pendingPrompts.filter((p) => p.sessionId !== sessionId);
  save();
}

/**
 * Runs at app launch and every five (simulated) minutes of monitored use.
 * Labeling phase: [tool_2 extract] → [tool_4 execute] label_prompt.
 * Intervening phase: process 2 (extract → model assign → tool_3 evaluate/translate → tool_4 execute).
 */
export async function check(ctx: ContextRecord): Promise<CheckResult> {
  sense(ctx); // [tool_1 extract]
  const s = getState();
  if (!s.monitoredApps.includes(ctx.appId)) return { kind: 'none', reason: 'app not monitored' };
  const features = extractFeatures(ctx, s.usageContext.sessions); // [tool_2 extract]

  if (s.phase === 'labeling' || (s.phase === 'intervening' && s.models.length === 0)) {
    if (s.pendingPrompts.some((p) => p.sessionId === ctx.sessionId)) return { kind: 'none', reason: 'prompt already open' };
    const prompt = { id: uid('prompt'), sessionId: ctx.sessionId, appId: ctx.appId, simTime: ctx.simTime, features };
    s.pendingPrompts.push(prompt); // [tool_4 execute] → label_prompt
    save();
    const app = appById(ctx.appId)?.name ?? ctx.appId;
    return { kind: 'label_prompt', promptId: prompt.id, appId: ctx.appId, sessionId: ctx.sessionId, text: `Right now, are you overusing ${app}?` };
  }
  if (s.phase !== 'intervening') return { kind: 'none', reason: 'setup' };
  return runIntervention(ctx, features);
}

/** [human assign] label_prompt → overuse_labels (in the moment) */
export function answerLabelPrompt(promptId: string, overuse: boolean | null): void {
  const s = getState();
  const p = s.pendingPrompts.find((x) => x.id === promptId);
  if (!p) return;
  s.pendingPrompts = s.pendingPrompts.filter((x) => x.id !== promptId);
  if (overuse === null) return save(); // dismissed
  s.labels.push({ id: uid('label'), sessionId: p.sessionId, appId: p.appId, simTime: p.simTime, features: p.features, overuse, source: 'in_moment' });
  log(`Label (in the moment): ${appById(p.appId)?.name} → ${overuse ? 'overuse' : 'not overuse'}`);
  const own = s.labels.length;
  if (s.phase === 'labeling' && own >= LABELS_NEEDED && s.training.status !== 'running') void startTraining('initial labeling complete');
}

/** [tool_2 compose] → training_data, then [model train] → overuse_model. Runs in the background. */
export async function startTraining(reason: string): Promise<void> {
  const s = getState();
  if (s.training.status === 'running') return;
  s.training = { status: 'running', reason, startedAt: Date.now(), error: null };
  const version = (s.trainingData?.version ?? 0) + 1;
  const td = composeTrainingData(otherUsersData, s.labels, s.simNow, version); // [tool_2 compose]
  s.trainingData = td;
  const labelsUsed = s.labels.length;
  log(`Training data v${version} composed: ${td.ownCount} own rows (weighted) + ${td.otherCount} other-user rows. Training (${reason})…`);
  try {
    const model = await trainModel(td, s.models.length + 1, s.simNow); // [model train]
    s.models.push(model);
    s.labelsAtLastTrain = labelsUsed;
    s.training = { status: 'idle', reason: null, startedAt: null, error: null };
    if (s.phase === 'labeling') s.phase = 'intervening';
    log(`Model v${model.version} trained (${model.provider}). ${model.rationale}`);
  } catch (e) {
    s.training = { status: 'error', reason, startedAt: null, error: e instanceof Error ? e.message : String(e) };
    log(`Training failed: ${s.training.error}`);
  }
  save();
}

// ---------------- Process 2: Adaptive just-in-time intervention ----------------

async function runIntervention(ctx: ContextRecord, features: Intervention['features']): Promise<CheckResult> {
  const s = getState();
  const model = s.models[s.models.length - 1];
  if (s.interventions.some((i) => i.sessionId === ctx.sessionId && i.userResponse === null)) return { kind: 'none', reason: 'intervention already open' };
  if (inFlight.has(ctx.sessionId)) return { kind: 'none', reason: 'classification in progress' };
  inFlight.add(ctx.sessionId);
  try {
    const prediction = await classify(model, features); // [model assign]
    log(`Check ${appById(ctx.appId)?.name} (${ctx.trigger}): ${prediction.label} p=${prediction.probability} (model v${model.version})`);
    if (prediction.label !== 'overuse') return { kind: 'pass', prediction, modelVersion: model.version };
    const importances = featureImportances(model, features); // [tool_3 evaluate]
    const explanations = buildExplanations(importances, features, ctx.appId); // [tool_3 translate]
    const intervention: Intervention = { // [tool_4 execute] → intervention
      id: uid('iv'),
      sessionId: ctx.sessionId,
      appId: ctx.appId,
      simTime: ctx.simTime,
      typingTask: Array.from({ length: 12 }, () => Math.floor(Math.random() * 10)).join(''),
      prediction,
      featureImportances: importances,
      explanations,
      features,
      modelVersion: model.version,
      feedback: null,
      userResponse: null,
      appAccess: null,
    };
    s.interventions.push(intervention);
    save();
    return { kind: 'intervention', intervention };
  } finally {
    inFlight.delete(ctx.sessionId);
  }
}

/**
 * [human assign] feedback (optional) + [human specify] user_response → [tool_4 execute] app_access
 * → [tool_2 compose] (feedback becomes a recency-weighted label; training_data_2 is composed at the nightly retrain).
 */
export function respondToIntervention(id: string, feedback: Feedback | null, response: UserResponse, simTime: number): Intervention | null {
  const s = getState();
  const iv = s.interventions.find((x) => x.id === id);
  if (!iv || iv.userResponse) return iv ?? null;
  iv.feedback = feedback;
  iv.userResponse = response;
  iv.appAccess = response === 'leave' ? 'exited' : 'continued';
  if (response === 'leave') endSession(iv.sessionId, simTime);
  if (feedback) {
    const overuse = feedback === 'agree' ? iv.prediction.label === 'overuse' : iv.prediction.label !== 'overuse';
    s.labels.push({ id: uid('label'), sessionId: iv.sessionId, appId: iv.appId, simTime: iv.simTime, features: iv.features, overuse, source: 'feedback' });
  }
  log(`Intervention on ${appById(iv.appId)?.name}: feedback=${feedback ?? 'none'}, ${iv.appAccess}`);
  save();
  return iv;
}

/** Nightly retrain: when the simulated clock passes 03:00 and new labels exist. Closes the process-2 loop. */
export function advanceClock(simNow: number): void {
  const s = getState();
  const prev = s.simNow;
  s.simNow = Math.max(s.simNow, simNow);
  const boundary = new Date(s.simNow);
  boundary.setHours(NIGHTLY_HOUR, 0, 0, 0);
  if (boundary.getTime() > s.simNow) boundary.setDate(boundary.getDate() - 1);
  const crossed = prev < boundary.getTime() && s.simNow >= boundary.getTime();
  if (crossed && s.phase === 'intervening') {
    s.lastNightlyRetrain = boundary.getTime();
    if (s.labels.length > s.labelsAtLastTrain) void startTraining('nightly retrain');
    else log('Nightly retrain skipped: no new feedback since last training.');
  }
  save();
}

// ---------------- Process 4: Retrospective overuse labeling ----------------

/** [tool_4 extract] usage_context → app_usage_history */
export function appUsageHistory() {
  const s = getState();
  return s.usageContext.sessions
    .filter((x) => x.end !== null)
    .slice()
    .sort((a, b) => b.start - a.start)
    .slice(0, 200)
    .map((x) => ({
      ...x,
      labels: s.labels.filter((l) => l.sessionId === x.id).map((l) => ({ source: l.source, overuse: l.overuse })),
    }));
}

/** [human assign] app_usage_history → retrospective_labels */
export function addRetrospectiveLabel(sessionId: string, overuse: boolean): OveruseLabel | null {
  const s = getState();
  const session = s.usageContext.sessions.find((x) => x.id === sessionId);
  if (!session) return null;
  s.labels = s.labels.filter((l) => !(l.sessionId === sessionId && l.source === 'retrospective'));
  const label: OveruseLabel = { id: uid('label'), sessionId, appId: session.appId, simTime: session.start, features: session.featuresAtStart, overuse, source: 'retrospective' };
  s.labels.push(label);
  log(`Retrospective label: ${appById(session.appId)?.name} at ${new Date(session.start).toLocaleString()} → ${overuse ? 'overuse' : 'not overuse'}`);
  if (s.phase === 'labeling' && s.labels.length >= LABELS_NEEDED && s.training.status !== 'running') void startTraining('initial labeling complete');
  return label;
}

export function publicState(): PublicState {
  const s = getState();
  const { rows: _rows, ...tdMeta } = s.trainingData ?? ({} as never);
  return {
    phase: s.phase,
    monitoredApps: s.monitoredApps,
    simNow: s.simNow,
    labelsNeeded: LABELS_NEEDED,
    minLabelsToTrain: MIN_LABELS_TO_TRAIN,
    ownLabelCount: s.labels.length,
    labels: s.labels,
    models: s.models,
    trainingData: s.trainingData ? tdMeta : null,
    interventions: s.interventions.slice(-50),
    training: s.training,
    lastNightlyRetrain: s.lastNightlyRetrain,
    provider: PROVIDER,
    log: s.log.slice(-80),
  };
}
