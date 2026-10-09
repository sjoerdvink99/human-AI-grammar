// The four processes of the design, orchestrated over the shared AppState.
import fs from "node:fs";
import path from "node:path";
import { parseCsv } from "./csv.js";
import { normalizeLabel } from "./dsl.js";
import { modelAssign, modelTrain } from "./model.js";
import { sampleDocuments } from "./sample.js";
import { emptyState, type AppState, type Doc, type FeedbackRecord } from "./types.js";
import { extractFeatures, extractPool } from "./tools/tool1_features.js";
import {
  composeTrainingSet,
  composeTrainingSetUpdate,
  extractNextInstance,
  extractSeedBatch,
} from "./tools/tool2_data.js";
import { evaluateInstance, translateExplanation } from "./tools/tool3_scoring.js";
import {
  applyFeedback,
  buildBatchInstruction,
  buildQuestion,
  extractFeatureList,
  extractKwic,
  normalizeFeedback,
} from "./tools/tool4_tasks.js";

const STATE_FILE = path.resolve("data/state.json");

export let state: AppState = load();

function load(): AppState {
  try {
    return { ...emptyState(), ...JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) };
  } catch {
    return emptyState();
  }
}
export function save() {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));
}
export function reset() {
  state = emptyState();
  save();
}

export class UserError extends Error {}

const latestClassifier = () => state.classifiers[state.classifiers.length - 1];
const selectedDocs = (): Doc[] => {
  const sel = new Set(state.selection);
  return state.documents.filter((d) => sel.has(d.id));
};
const labelSet = () => [...new Set(state.trainingSet.map((r) => r.label))];

// ---------------------------------------------------------------- corpus (r1*, r2)

export function loadSample() {
  state = { ...emptyState(), ...sampleDocuments() };
  save();
}

export function loadCsv(csv: string, textColumn?: string) {
  const rows = parseCsv(csv);
  if (rows.length < 2) throw new UserError("The CSV needs a header row and at least one data row.");
  const header = rows[0].map((h) => h.trim());
  const ti = textColumn ? header.indexOf(textColumn) : header.findIndex((h) => /^(text|body|content|message|document)$/i.test(h));
  if (ti < 0) throw new UserError(`No text column found. Columns: ${header.join(", ")}. Name one "text".`);
  const idCol = header.findIndex((h) => /^id$/i.test(h));
  const columns = header.filter((_, i) => i !== ti && i !== idCol);
  const documents: Doc[] = rows
    .slice(1)
    .filter((r) => (r[ti] ?? "").trim())
    .map((r, i) => ({
      id: idCol >= 0 && r[idCol] ? String(r[idCol]) : `d${String(i + 1).padStart(4, "0")}`,
      text: r[ti].trim(),
      meta: Object.fromEntries(header.map((h, j) => [h, r[j] ?? ""]).filter((_, j) => j !== ti && j !== idCol)),
    }));
  if (new Set(documents.map((d) => d.id)).size !== documents.length) throw new UserError("Document ids must be unique.");
  state = { ...emptyState(), documents, columns };
  save();
}

// ---------------------------------------------------------------- process 1

/** [human select] -> r3*, then [tool_1 extract] -> r4, [tool_2 extract] -> r5, [tool_4 execute] -> r6 */
export function process1Select(ids: string[]) {
  const known = new Set(state.documents.map((d) => d.id));
  const selection = ids.filter((id) => known.has(id));
  if (selection.length < 4) throw new UserError("Select at least 4 documents.");
  state = { ...state, ...emptyState(), documents: state.documents, columns: state.columns, featureLabels: state.featureLabels };
  state.selection = selection; // r3*
  state.features = extractFeatures(selectedDocs()); // r4   [tool_1 extract]
  state.seedBatch = extractSeedBatch(state.features); // r5   [tool_2 extract]
  state.batchInstruction = buildBatchInstruction(state.seedBatch.length, selection.length, []); // r6   [tool_4 execute]
  save();
}

/** [human assign] -> r7*, [tool_2 compose] -> r8, [model train] -> r9 */
export async function process1LabelAndTrain(labels: Record<string, string>) {
  const r7: Record<string, string> = {};
  for (const id of state.seedBatch) {
    const l = normalizeLabel(labels[id] ?? "");
    if (l) r7[id] = l;
  }
  if (new Set(Object.values(r7)).size < 2) throw new UserError("Use at least two different labels before training.");
  state.seedLabels = r7;
  const r8 = composeTrainingSet(state.documents, state.selection, state.seedBatch, r7);
  const r9 = await modelTrain(r8);
  state.trainingSet = r8;
  state.trainingSetVersion = 1;
  state.classifiers = [{ version: 1, dsl: r9.dsl, notes: r9.notes, trainedOn: 1, trainingSize: r8.length, createdAt: new Date().toISOString() }];
  state.current = null;
  save();
}

// ---------------------------------------------------------------- process 2 (teaching loop)

/**
 * Steps 1–6: [tool_1 extract] -> r10, [tool_2 extract] -> r11, [model assign] -> r12,
 * [tool_3 evaluate] -> r13, [tool_3 translate] -> r14*, [tool_4 execute] -> r15
 */
export async function process2Next() {
  const clf = latestClassifier();
  if (!clf) throw new UserError("Train a first classifier in step 1.");
  state.pool = extractPool(selectedDocs(), state.trainingSet, clf.dsl); // r10
  const instance = extractNextInstance(state.pool, state.documents); // r11
  if (!instance) {
    state.current = null;
    save();
    return;
  }
  const labels = labelSet();
  const r12 = await modelAssign(clf.dsl, instance, labels);
  const r13 = evaluateInstance(clf.dsl, instance, r12.label);
  const r14 = translateExplanation(clf.dsl, instance, r12.label, r13);
  const r15 = buildQuestion(instance, r12.label, r12.reason, r14, labels, clf.version);
  state.current = { instance, prediction: r12.label, evaluation: r13, explanation: r14, question: r15 };
  save();
}

/**
 * Steps 7–11: [human assign] -> r16, [human specify] -> r17, [tool_4 execute] -> r18,
 * [tool_2 compose] -> r8_2, [model train] -> r9 (loop back to the start of process 2)
 */
export async function process2Answer(answer: string, feedback: Partial<FeedbackRecord>) {
  const round = state.current;
  const clf = latestClassifier();
  if (!round || !clf) throw new UserError("No open question.");
  const r16 = normalizeLabel(answer);
  if (!r16) throw new UserError("Choose or type a label.");
  const r17 = normalizeFeedback(feedback, round.instance);
  const r18 = applyFeedback(clf.dsl, round.instance, r16);
  const r8 = composeTrainingSetUpdate(state.trainingSet, round.instance, r16, r17);
  const r9 = await modelTrain(r8, clf.dsl);
  state.trainingSet = r8;
  state.trainingSetVersion += 1;
  state.classifiers.push({
    version: clf.version + 1,
    dsl: r9.dsl,
    notes: r9.notes,
    trainedOn: state.trainingSetVersion,
    trainingSize: r8.length,
    createdAt: new Date().toISOString(),
  });
  state.rounds.push({ ...round, answer: r16, feedback: r17, outcome: r18 });
  state.current = null;
  save();
  return r18;
}

/** Revert to an earlier classifier version (earlier versions are kept for comparison). */
export function revertClassifier(version: number) {
  const c = state.classifiers.find((x) => x.version === version);
  if (!c) throw new UserError("Unknown version.");
  state.classifiers.push({ ...c, version: latestClassifier()!.version + 1, notes: `Reverted to v${version}. ${c.notes}`, createdAt: new Date().toISOString() });
  state.current = null;
  save();
}

// ---------------------------------------------------------------- process 3

/** [human select] -> r19, [tool_4 extract] -> r20* */
export function process3Kwic(term: string) {
  return extractKwic(term, selectedDocs(), state.trainingSet);
}

// ---------------------------------------------------------------- process 4

/** [tool_4 extract] -> r21* */
export function process4Features() {
  return extractFeatureList(state.features);
}

/** [human assign] -> r22 */
export function process4Assign(term: string, label: string) {
  const l = label === "irrelevant" ? label : normalizeLabel(label);
  if (!l) delete state.featureLabels[term];
  else state.featureLabels[term] = l;
  save();
}
