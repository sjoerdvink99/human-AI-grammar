// interaction_logs: JSON-file persistence, seeded with a synthetic history on first run.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { InteractionLog } from "../shared/types.js";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "data", "logs.json");

function seed(): InteractionLog[] {
  const sessions: [string, string[]][] = [
    ["write the weekly report", ["docs", "sheets", "mail"]],
    ["fix the login bug", ["editor", "terminal", "browser"]],
    ["prepare slides for monday", ["slides", "docs", "browser"]],
    ["answer emails", ["mail", "calendar", "chat"]],
    ["team standup", ["video", "chat", "notes"]],
    ["fix the payment bug", ["editor", "terminal", "browser", "chat"]],
    ["read the research paper", ["pdf", "notes"]],
  ];
  const logs: InteractionLog[] = [];
  const start = Date.now() - 14 * 24 * 3600_000;
  sessions.forEach(([goal, apps], i) => {
    apps.forEach((appId, j) => {
      const t = new Date(start + i * 2 * 24 * 3600_000 + j * 60_000).toISOString();
      logs.push({ timestamp: t, appId, action: "open", goal, durationSec: (apps.length - j) * 900 });
    });
  });
  logs.push({ timestamp: new Date(start).toISOString(), appId: "music", action: "open", durationSec: 3600 });
  return logs;
}

export function readLogs(): InteractionLog[] {
  if (!existsSync(FILE)) {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, JSON.stringify(seed(), null, 2));
  }
  return JSON.parse(readFileSync(FILE, "utf8"));
}

export function appendLogs(entries: InteractionLog[]): InteractionLog[] {
  const logs = [...readLogs(), ...entries].slice(-2000);
  writeFileSync(FILE, JSON.stringify(logs, null, 2));
  return logs;
}

export function resetLogs(): InteractionLog[] {
  const logs = seed();
  writeFileSync(FILE, JSON.stringify(logs, null, 2));
  return logs;
}
