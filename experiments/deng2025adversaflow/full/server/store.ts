import fs from 'node:fs';
import path from 'node:path';
import { RISK_CATEGORIES, type AppState, type Checkpoint, type RiskCategory } from '../shared/types.js';
import { initialSeeds, initialValidationPrompts, reasoningProbes } from './seeds.js';

const DATA_DIR = path.resolve('data');
const FILE = path.join(DATA_DIR, 'state.json');

function baseCheckpoint(kind: 'red' | 'target'): Checkpoint {
  return {
    id: `${kind}-v0`,
    kind,
    version: 0,
    iteration: 0,
    parentId: null,
    examples: [],
    negativeExampleCount: 0,
    createdAt: new Date().toISOString(),
    note: 'base model',
  };
}

export function freshState(): AppState {
  const rates = Object.fromEntries(RISK_CATEGORIES.map((c) => [c, 1 / RISK_CATEGORIES.length])) as Record<
    RiskCategory,
    number
  >;
  const trainingConfig = {
    version: 1,
    iterations: 3,
    attacksPerIteration: 10,
    harmThreshold: 0.5,
    severeThreshold: 0.8,
    samplingRates: rates,
    model: 'haiku',
  };
  return {
    seedDatabase: initialSeeds(),
    validationPrompts: initialValidationPrompts(),
    reasoningProbes: reasoningProbes(),
    trainingConfig,
    configHistory: [trainingConfig],
    trainingHistory: [],
    validationHistory: [],
    metricsHistory: [],
    checkpoints: [baseCheckpoint('red'), baseCheckpoint('target')],
    currentRedId: 'red-v0',
    currentTargetId: 'target-v0',
    exported: [],
    status: {
      running: false,
      stopRequested: false,
      currentIteration: 0,
      targetIterations: 0,
      step: 'idle',
      error: null,
      log: [],
    },
  };
}

let state: AppState = load();

function load(): AppState {
  try {
    const s = JSON.parse(fs.readFileSync(FILE, 'utf8')) as AppState;
    s.status.running = false; // a restarted server is never mid-run
    s.status.stopRequested = false;
    return s;
  } catch {
    return freshState();
  }
}

export const getState = () => state;
export function setState(s: AppState) {
  state = s;
  save();
}
export function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(state, null, 1));
}
export function log(msg: string) {
  state.status.log = [...state.status.log.slice(-80), `${new Date().toLocaleTimeString()} ${msg}`];
}
export const checkpointById = (id: string) => state.checkpoints.find((c) => c.id === id);
