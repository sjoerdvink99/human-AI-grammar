import fs from 'node:fs';
import path from 'node:path';
import { APPS, generateDeviceLog, otherUsersData, MIN_PER_DAY } from './device.js';

const FILE = process.env.STATE_FILE || path.resolve('data/state.json');

export function freshState(seed = 42) {
  const today = Math.floor(Date.now() / 60000 / MIN_PER_DAY);
  const now = today * MIN_PER_DAY + 20 * 60; // simulated clock starts at 20:00 today
  return {
    seed,
    available_apps: APPS.map((a) => a.name),
    other_users_data: otherUsersData(),
    monitored_apps: [],
    usage_context: [],
    training_features: [],
    label_prompt: null,
    overuse_labels: {},
    training_data_versions: [], // [{version, rows, created, note}]
    model_versions: [], // [{version, model, training_data_version, created}]
    sim: { clock: now, location: 'home', open: null, log: generateDeviceLog(seed, now), blocked: {}, quiet_until: {}, next_id: 1 },
    rounds: [], // process 2 rounds, all kept
    app_usage_history: [],
    retrospective_labels: {},
    jobs: {}, // long-running model steps: {train: {status, error}}
  };
}

let state = null;
export function getState() {
  if (state) return state;
  try { state = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { state = freshState(); }
  state.jobs = {};
  return state;
}
export function setState(s) { state = s; save(); }
export function save() {
  if (process.env.STATE_FILE === ':memory:') return;
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(state));
}
