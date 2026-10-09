// Process 1: (r1)* + (r2)* -> [tool_1 execute] -> (r3)* -> [model_1 assign] -> (r4)*
//            -> [model_1 generate]~ -> (r5)* -> [tool_3 compose] -> (r6 tabular)
import { VERDICTS, type AppState, type Example, type PromptConfig, type ResultRow, type RunOutput, type Verdict } from "../shared/types";
import { callModel, callModelJson, chunk, pool } from "./llm";
import { getState, job, setState } from "./store";

/** [tool_1 execute]: run each prompt configuration on each example (system under test). */
export async function executeRuns_tool1(
  configs: PromptConfig[],
  examples: Example[],
  onProgress: (done: number, total: number) => void,
): Promise<RunOutput[]> {
  const pairs = configs.flatMap((c) => examples.map((e) => ({ c, e })));
  let done = 0;
  return pool(pairs, 6, async ({ c, e }) => {
    const t0 = Date.now();
    let output = "";
    let error: string | undefined;
    try {
      output = await callModel({
        role: "sut",
        model: c.model,
        system: "You are a helpful assistant.",
        prompt: c.template.includes("{{input}}") ? c.template.replaceAll("{{input}}", e.input) : `${c.template}\n\n${e.input}`,
      });
    } catch (err) {
      error = (err as Error).message;
    }
    onProgress(++done, pairs.length);
    return {
      id: `${c.id}__${e.id}`,
      configId: c.id,
      exampleId: e.id,
      output,
      latencyMs: Date.now() - t0,
      outputLength: output.length,
      error,
    };
  });
}

function itemBlock(o: RunOutput, ex: Example | undefined) {
  return `### item ${o.id}\nINPUT: ${ex?.input ?? ""}\nREFERENCE: ${ex?.reference ?? "(none)"}\nOUTPUT: ${o.error ? `(error: ${o.error})` : o.output}`;
}

/** [model_1 assign]: judge verdict (r4) per output, from a fixed label set. */
export async function assignVerdicts_model1(outputs: RunOutput[], examples: Example[]): Promise<Record<string, Verdict>> {
  const exById = new Map(examples.map((e) => [e.id, e]));
  const result: Record<string, Verdict> = {};
  await pool(chunk(outputs, 8), 3, async (batch) => {
    const ids = batch.map((o) => o.id);
    const parsed = await callModelJson(
      {
        role: "model_1",
        system:
          "You are a strict evaluator of AI assistant outputs. You label each output with exactly one verdict: " +
          "pass (correct and fully satisfies the request), partial (partly correct, incomplete, or ignores an instruction), " +
          "fail (wrong, missing, refused, or off-task). Reply with JSON only.",
        prompt:
          `Label each item. Return a JSON array: [{"id": string, "verdict": "pass"|"partial"|"fail"}] with one entry per item.\n\n` +
          batch.map((o) => itemBlock(o, exById.get(o.exampleId))).join("\n\n"),
      },
      (v) => {
        if (!Array.isArray(v)) throw new Error("expected array");
        const map: Record<string, Verdict> = {};
        for (const x of v as { id: string; verdict: string }[]) {
          if (!ids.includes(x.id)) continue;
          if (!(VERDICTS as readonly string[]).includes(x.verdict)) throw new Error(`invalid verdict ${x.verdict}`);
          map[x.id] = x.verdict as Verdict;
        }
        const missing = ids.filter((id) => !map[id]);
        if (missing.length) throw new Error(`missing ids ${missing.join(",")}`);
        return map;
      },
    );
    Object.assign(result, parsed);
  });
  return result;
}

/** [model_1 generate]~: rationale (r5) per output, given its verdict. */
export async function generateRationales_model1(
  outputs: RunOutput[],
  examples: Example[],
  verdicts: Record<string, Verdict>,
): Promise<Record<string, string>> {
  const exById = new Map(examples.map((e) => [e.id, e]));
  const result: Record<string, string> = {};
  await pool(chunk(outputs, 8), 3, async (batch) => {
    const ids = batch.map((o) => o.id);
    const parsed = await callModelJson(
      {
        role: "model_1",
        system: "You explain evaluation verdicts for AI assistant outputs concisely and concretely. Reply with JSON only.",
        prompt:
          `For each item, write a one- or two-sentence rationale explaining its verdict, naming the specific problem if any. ` +
          `Return a JSON array: [{"id": string, "rationale": string}].\n\n` +
          batch.map((o) => `${itemBlock(o, exById.get(o.exampleId))}\nVERDICT: ${verdicts[o.id]}`).join("\n\n"),
      },
      (v) => {
        if (!Array.isArray(v)) throw new Error("expected array");
        const map: Record<string, string> = {};
        for (const x of v as { id: string; rationale: string }[]) {
          if (ids.includes(x.id) && typeof x.rationale === "string" && x.rationale.trim()) map[x.id] = x.rationale.trim();
        }
        const missing = ids.filter((id) => !map[id]);
        if (missing.length) throw new Error(`missing ids ${missing.join(",")}`);
        return map;
      },
    );
    Object.assign(result, parsed);
  });
  return result;
}

/** [tool_3 compose]: join r1, r2, r3, r4, r5 (and r10 when present) into the results table r6. */
export function composeResultsTable_tool3(s: Pick<AppState, "configs" | "examples" | "outputs" | "verdicts" | "rationales" | "topics">): ResultRow[] {
  const cfg = new Map(s.configs.map((c) => [c.id, c]));
  const ex = new Map(s.examples.map((e) => [e.id, e]));
  return s.outputs.map((o) => ({
    id: o.id,
    configId: o.configId,
    configName: cfg.get(o.configId)?.name ?? o.configId,
    exampleId: o.exampleId,
    input: ex.get(o.exampleId)?.input ?? "",
    output: o.output,
    verdict: s.verdicts[o.id] ?? "fail",
    rationale: s.rationales[o.id] ?? "",
    latencyMs: o.latencyMs,
    outputLength: o.outputLength,
    topic: s.topics?.topicLabels[o.exampleId],
  }));
}

export async function runProcess1() {
  const j = job("process1");
  try {
    const { configs, examples } = getState();
    j.step("tool_1 execute: running configurations", 0);
    const outputs = await executeRuns_tool1(configs, examples, (d, t) => j.step(`tool_1 execute: ${d}/${t} runs`, (d / t) * 0.5));
    setState({ outputs, verdicts: {}, rationales: {}, table: [], insights: null });
    j.step("model_1 assign: labelling verdicts", 0.55);
    const verdicts = await assignVerdicts_model1(outputs, examples);
    setState({ verdicts });
    j.step("model_1 generate: writing rationales", 0.75);
    const rationales = await generateRationales_model1(outputs, examples, verdicts);
    j.step("tool_3 compose: building results table", 0.95);
    const table = composeResultsTable_tool3({ ...getState(), outputs, verdicts, rationales });
    setState({ rationales, table });
    j.done();
  } catch (e) {
    j.fail(e);
  }
}
