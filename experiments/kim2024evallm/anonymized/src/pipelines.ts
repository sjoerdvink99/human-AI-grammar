// Orchestration of processes that chain several steps. Each step is labelled with its design step.
import { api } from "./api";
import { setProgress, useStore } from "./store";
import {
  composeGenerationRequests, composeHistoryEntry, composeJudgeRequests, kmeans, pool,
  selectExperimentInputs, summarizeByCriterion, uid,
} from "../shared/tools";
import type { Evaluation, Output, TextItem } from "../shared/types";

const get = () => useStore.getState();
const errorsOf = (rs: unknown[]) => rs.filter((r) => r instanceof Error) as Error[];

async function generateAll(key: string, prompt: string, inputs: TextItem[], configIds: string[] | null, onOutput: (o: Output) => void) {
  const { configs, runSettings } = get();
  const chosen = configIds ? configs.filter((c) => configIds.includes(c.id)) : configs;
  // [tool_1 compose] → r6 / r32
  const requests = composeGenerationRequests(prompt, inputs, chosen, runSettings);
  let errors = 0;
  setProgress(key, { label: "Generating outputs", done: 0, total: requests.length, errors });
  // [model_1 generate]~ → r7 / r33
  const rs = await pool(requests, runSettings.concurrency, async (req) => {
    const text = await api.generate(req);
    const o: Output = { id: uid("out"), inputId: req.inputId, configId: req.configId, rep: req.rep, text };
    onOutput(o);
    return o;
  }, (done, r) => { if (r instanceof Error) errors++; setProgress(key, { label: "Generating outputs", done, total: requests.length, errors }); });
  return { outputs: rs.filter((r): r is Output => !(r instanceof Error)), errors: errorsOf(rs) };
}

async function judgeAll(key: string, task: string, outputs: Output[], inputs: TextItem[], onEvals: (e: Evaluation[]) => void) {
  const { criteria, runSettings } = get();
  // [tool_1 compose] → r8 / r27 / r34 / r54
  const requests = composeJudgeRequests(task, outputs, inputs, criteria);
  let errors = 0;
  setProgress(key, { label: "Judging outputs", done: 0, total: requests.length, errors });
  // [model_2 evaluate]~ → r9 / r28 / r35 / r55
  const rs = await pool(requests, runSettings.concurrency, async (req) => {
    const ev = await api.judge(req, runSettings.judgeModel);
    onEvals(ev);
    return ev;
  }, (done, r) => { if (r instanceof Error) errors++; setProgress(key, { label: "Judging outputs", done, total: requests.length, errors }); });
  return { requests, errors: errorsOf(rs) };
}

/** Process 1: r1+r2+r3+r4+r5 → r7 → r9 → r10/r11, then a history entry (r48). */
export async function runWorkbench() {
  const { prompt, testInputs, criteria } = get();
  if (!testInputs.length || !criteria.length) throw new Error("Add at least one test input and one criterion.");
  useStore.setState({ outputs: [], evaluations: [] });
  const gen = await generateAll("workbench", prompt, testInputs, null, (o) => useStore.setState((s) => ({ outputs: [...s.outputs, o] })));
  const jud = await judgeAll("workbench", prompt, gen.outputs, testInputs, (e) => useStore.setState((s) => ({ evaluations: [...s.evaluations, ...e] })));
  setProgress("workbench", undefined);
  const s = get();
  // [tool_1 compose] r4 + r3 + r10 → r48 (Process 14)
  useStore.setState({ history: [...s.history, composeHistoryEntry(s.configs, s.criteria, summarizeByCriterion(s.outputs, s.evaluations))] });
  return [...gen.errors, ...jud.errors];
}

/** Process 3: r12 → [model_3 translate] r13 → [tool_2 assign] r14 */
export async function runClustering(k: number) {
  const { dataset } = get();
  const batches: TextItem[][] = [];
  for (let i = 0; i < dataset.length; i += 15) batches.push(dataset.slice(i, i + 15));
  let errors = 0;
  setProgress("cluster", { label: "Embedding texts", done: 0, total: batches.length, errors });
  const features: Record<string, number[]> = {};
  const rs = await pool(batches, 3, async (b) => Object.assign(features, (await api.featurize(b)).vectors),
    (done, r) => { if (r instanceof Error) errors++; setProgress("cluster", { label: "Embedding texts", done, total: batches.length, errors }); });
  const ids = Object.keys(features);
  const assign = kmeans(ids.map((id) => features[id]), k, 7);
  const clusters = Object.fromEntries(ids.map((id, i) => [id, `C${assign[i] + 1}`]));
  useStore.setState({ features, clusters });
  setProgress("cluster", undefined);
  return errorsOf(rs);
}

/** Process 9 model part: r25 + r26 → [compose] r27 → [model_2 evaluate] r28 */
export async function runAlignJudge() {
  const { alignItems, prompt } = get();
  useStore.setState({ alignJudge: [] });
  const outputs: Output[] = alignItems.map((a) => ({ id: a.id, inputId: a.id, configId: "", rep: 0, text: a.output }));
  const inputs = alignItems.map((a) => ({ id: a.id, text: a.input }));
  const r = await judgeAll("align", prompt, outputs, inputs, (e) => useStore.setState((s) => ({ alignJudge: [...s.alignJudge, ...e] })));
  setProgress("align", undefined);
  return r.errors;
}

/** Process 10: r30 → [tool select] r31 → r32 → r33 → r34 → r35 */
export async function runExperiment() {
  const { dataset, clusters, experimentSpec, prompt } = get();
  const inputs = selectExperimentInputs(dataset, clusters, experimentSpec);
  if (!inputs.length) throw new Error("No inputs selected — cluster the dataset first and pick clusters.");
  useStore.setState({ experimentInputs: inputs, experimentOutputs: [], experimentEvals: [], experimentRequests: [], metaVerdicts: [] });
  const gen = await generateAll("experiment", prompt, inputs, experimentSpec.configIds.length ? experimentSpec.configIds : null,
    (o) => useStore.setState((s) => ({ experimentOutputs: [...s.experimentOutputs, o] })));
  const jud = await judgeAll("experiment", prompt, gen.outputs, inputs, (e) => useStore.setState((s) => ({ experimentEvals: [...s.experimentEvals, ...e] })));
  useStore.setState({ experimentRequests: jud.requests });
  setProgress("experiment", undefined);
  return [...gen.errors, ...jud.errors];
}

/** Process 11: r30 + r34 + r35 → [model_4 evaluate] r40 */
export async function runMetaJudge() {
  const { experimentSpec, experimentRequests, experimentEvals, runSettings } = get();
  useStore.setState({ metaVerdicts: [] });
  let errors = 0;
  setProgress("meta", { label: "Auditing judge", done: 0, total: experimentRequests.length, errors });
  const rs = await pool(experimentRequests, runSettings.concurrency, async (req) => {
    const v = await api.metaJudge(experimentSpec, req, experimentEvals.filter((e) => e.outputId === req.outputId));
    useStore.setState((s) => ({ metaVerdicts: [...s.metaVerdicts, ...v] }));
    return v;
  }, (done, r) => { if (r instanceof Error) errors++; setProgress("meta", { label: "Auditing judge", done, total: experimentRequests.length, errors }); });
  setProgress("meta", undefined);
  return errorsOf(rs);
}

/** Process 15: r1 + r52 + r53 + r3 → r54 → [model_2 evaluate] r55 */
export async function runImportEval() {
  const { importInputs, importOutputs, prompt } = get();
  useStore.setState({ importEvals: [] });
  const r = await judgeAll("import", prompt, importOutputs, importInputs, (e) => useStore.setState((s) => ({ importEvals: [...s.importEvals, ...e] })));
  setProgress("import", undefined);
  return r.errors;
}
