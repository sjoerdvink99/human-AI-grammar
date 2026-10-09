import fs from "node:fs";
import path from "node:path";
import type { AppState, JobStatus } from "../shared/types";
import { SEED_CONFIGS, SEED_EXAMPLES } from "./seed";

const FILE = path.resolve(process.env.STATE_FILE ?? "data/state.json");

export function emptyState(): AppState {
  return {
    configs: SEED_CONFIGS,
    examples: SEED_EXAMPLES,
    outputs: [],
    verdicts: {},
    rationales: {},
    table: [],
    topics: null,
    insights: null,
    slices: [],
    metrics: [],
  };
}

let state: AppState = load();

function load(): AppState {
  try {
    return { ...emptyState(), ...JSON.parse(fs.readFileSync(FILE, "utf8")) };
  } catch {
    return emptyState();
  }
}

export const getState = () => state;
export function setState(patch: Partial<AppState>) {
  state = { ...state, ...patch };
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(state, null, 2));
}
export function resetState() {
  setState(emptyState());
}

// ---- background job tracking (one per process) ----
const jobs: Record<string, JobStatus> = {};
export const getJobs = () => jobs;
export function job(name: string) {
  jobs[name] = { name, running: true, step: "starting", progress: 0 };
  return {
    step(step: string, progress: number) {
      jobs[name] = { ...jobs[name], step, progress };
    },
    done() {
      jobs[name] = { ...jobs[name], running: false, step: "done", progress: 1 };
    },
    fail(e: unknown) {
      jobs[name] = { ...jobs[name], running: false, error: (e as Error).message ?? String(e) };
    },
  };
}
export const isRunning = (name: string) => jobs[name]?.running === true;
