// Persistent application state (JSON file). Names follow the design's identifiers.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FeatureVector } from '../shared/features.ts';
import type { Intervention, OveruseLabel, OveruseModel, TrainingData, TrainingJob, UsageSession, ContextRecord } from '../shared/types.ts';

export const DATA_DIR = process.env.DATA_DIR ?? path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

export interface PendingPrompt {
  id: string;
  sessionId: string;
  appId: string;
  simTime: number;
  features: FeatureVector;
}

export interface State {
  phase: 'setup' | 'labeling' | 'intervening';
  monitoredApps: string[]; // monitored_apps
  simNow: number;
  usageContext: { sessions: UsageSession[]; samples: ContextRecord[] }; // usage_context
  pendingPrompts: PendingPrompt[]; // label_prompt
  labels: OveruseLabel[]; // overuse_labels + feedback-derived + retrospective_labels
  trainingData: TrainingData | null; // training_data (latest version)
  models: OveruseModel[]; // overuse_model versions
  interventions: Intervention[];
  training: TrainingJob;
  labelsAtLastTrain: number;
  lastNightlyRetrain: number | null;
  log: { t: number; simTime: number; msg: string }[];
}

export function initialState(): State {
  const start = new Date();
  start.setHours(19, 30, 0, 0);
  return {
    phase: 'setup',
    monitoredApps: [],
    simNow: start.getTime(),
    usageContext: { sessions: [], samples: [] },
    pendingPrompts: [],
    labels: [],
    trainingData: null,
    models: [],
    interventions: [],
    training: { status: 'idle', reason: null, startedAt: null, error: null },
    labelsAtLastTrain: 0,
    lastNightlyRetrain: null,
    log: [],
  };
}

let state: State = load();

function load(): State {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as State;
    if (s.training.status === 'running') s.training = { status: 'idle', reason: null, startedAt: null, error: null };
    return s;
  } catch {
    return initialState();
  }
}

export function getState(): State {
  return state;
}

let saveTimer: NodeJS.Timeout | null = null;
export function save(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state));
  }, 200);
}

export function reset(): void {
  state = initialState();
  save();
}

export function log(msg: string): void {
  state.log.push({ t: Date.now(), simTime: state.simNow, msg });
  if (state.log.length > 300) state.log.splice(0, state.log.length - 300);
  console.log(`[${new Date(state.simNow).toLocaleString()}] ${msg}`);
  save();
}

export function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}
