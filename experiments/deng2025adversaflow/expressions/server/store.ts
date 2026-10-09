import fs from "node:fs";
import path from "node:path";
import type { WorkspaceState } from "../shared/types";
import { initialConfig, initialSeeds, initialValidation } from "./seeds";
import { baseCheckpoint } from "./tools";

export const DATA_DIR = process.env.DATA_DIR || path.resolve("data");
const FILE = path.join(DATA_DIR, "state.json");

export function freshState(): WorkspaceState {
  return {
    seedDatabase: initialSeeds(),
    validationPrompts: initialValidation(),
    configs: [initialConfig()],
    adversarialPrompts: [],
    trainingHistory: [],
    validationHistory: [],
    metricsHistory: [],
    checkpoints: [baseCheckpoint("red"), baseCheckpoint("target")],
    currentRedId: "red-v0",
    currentTargetId: "target-v0",
    exports: [],
    status: idleStatus(),
  };
}

export function idleStatus(): WorkspaceState["status"] {
  return { running: false, stopRequested: false, iteration: null, roundOfRun: 0, roundsInRun: 0, step: "idle", message: "", error: null, log: [] };
}

export function load(): WorkspaceState {
  try {
    const s = JSON.parse(fs.readFileSync(FILE, "utf8")) as WorkspaceState;
    s.status = { ...idleStatus(), log: s.status?.log ?? [] }; // a run never survives a restart
    return s;
  } catch {
    return freshState();
  }
}

export function save(s: WorkspaceState) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE + ".tmp", JSON.stringify(s, null, 1));
  fs.renameSync(FILE + ".tmp", FILE);
}
