// history_1: saved record of past interactions and insights, persisted to a JSON file.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { History, HistoryStep, Round } from "../shared/types.ts";

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "data", "history.json");

let history: History = load();

function load(): History {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8")) as History;
  } catch {
    return { rounds: [] };
  }
}

function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(history));
}

const newId = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function getHistory(): History {
  return history;
}

export function currentRound(task: string): Round {
  let r = history.rounds.at(-1);
  if (!r || r.endedAt) {
    r = { id: newId("r"), startedAt: new Date().toISOString(), task, steps: [] };
    history.rounds.push(r);
    save();
  }
  return r;
}

/** Saves an exploration step into the open round (part of [tool_1 execute] closing P2/P3). */
export function saveStep(task: string, step: Omit<HistoryStep, "id" | "time">): HistoryStep {
  const r = currentRound(task);
  if (task) r.task = task;
  const full: HistoryStep = { ...step, id: newId("s"), time: new Date().toISOString() };
  r.steps.push(full);
  save();
  return full;
}

/** The analyst ends the analysis round; the next step opens a new one. */
export function endRound(): void {
  const r = history.rounds.at(-1);
  if (r && !r.endedAt) {
    r.endedAt = new Date().toISOString();
    if (!r.steps.length) history.rounds.pop();
    save();
  }
}

export function resetHistory(): void {
  history = { rounds: [] };
  save();
}
