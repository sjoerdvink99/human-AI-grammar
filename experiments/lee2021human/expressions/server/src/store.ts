// JSON-file persistence for application state.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_RULES } from "./tools/rules.ts";
import { Assessment, AssessmentModel, FeatureTable, PatientSession, RulesVersion, TrainingAnnotation, TrainingSession } from "./types.ts";

export const DATA_DIR = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const FILE = path.join(DATA_DIR, "store.json");

export interface Store {
  training: {
    source: "demo" | "upload";
    training_motions: TrainingSession[];
    training_annotations: TrainingAnnotation[];
    training_features: FeatureTable | null;
  } | null;
  assessment_model: AssessmentModel | null;
  /** All versions of assessment_rules; the last one is current. */
  assessment_rules: RulesVersion[];
  sessions: PatientSession[];
  assessments: Record<string, Assessment>;
}

function initial(): Store {
  return {
    training: null,
    assessment_model: null,
    assessment_rules: [{ version: 1, text: DEFAULT_RULES, createdAt: new Date().toISOString(), note: "Initial rules" }],
    sessions: [],
    assessments: {},
  };
}

let store: Store | null = null;

export function getStore(): Store {
  if (store) return store;
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  store = fs.existsSync(FILE) ? (JSON.parse(fs.readFileSync(FILE, "utf8")) as Store) : initial();
  return store;
}

export function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE + ".tmp", JSON.stringify(getStore()));
  fs.renameSync(FILE + ".tmp", FILE);
}

export function currentRules(): RulesVersion {
  const r = getStore().assessment_rules;
  return r[r.length - 1];
}

export function resetStore() {
  store = initial();
  save();
}
