// Persistence: one JSON project file plus an images directory.
import fs from "node:fs";
import path from "node:path";
import type { Project } from "../shared/types.ts";

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? "data");
export const IMAGE_DIR = path.join(DATA_DIR, "images");
const PROJECT_FILE = path.join(DATA_DIR, "project.json");

fs.mkdirSync(IMAGE_DIR, { recursive: true });

export function emptyProject(): Project {
  return {
    images: [],
    references: [],
    labels: { vocabulary: [], gold: {} },
    attributeSpec: { goal: "", attributes: [] },
    extractionConfig: { maxAttributes: 8, allowNewAttributes: true, batchSize: 6, notes: "" },
    schema: [],
    records: [],
    humanLabels: {},
    rounds: [],
    currentRound: -1,
    extraction: { phase: "idle", done: 0, total: 0 },
  };
}

let project: Project = load();

function load(): Project {
  try {
    const p = { ...emptyProject(), ...(JSON.parse(fs.readFileSync(PROJECT_FILE, "utf8")) as Project) };
    // An extraction cannot survive a restart.
    if (p.extraction.phase === "schema" || p.extraction.phase === "records")
      p.extraction = { ...p.extraction, phase: "error", message: "server restarted during extraction" };
    return p;
  } catch {
    return emptyProject();
  }
}

export function getProject(): Project {
  return project;
}

export function save(next: Project = project): Project {
  project = next;
  fs.writeFileSync(PROJECT_FILE + ".tmp", JSON.stringify(project, null, 1));
  fs.renameSync(PROJECT_FILE + ".tmp", PROJECT_FILE);
  return project;
}

export function update(fn: (p: Project) => void): Project {
  fn(project);
  return save();
}

export function reset(): Project {
  for (const f of fs.readdirSync(IMAGE_DIR)) fs.rmSync(path.join(IMAGE_DIR, f));
  return save(emptyProject());
}
