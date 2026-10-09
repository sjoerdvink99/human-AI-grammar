// Process 2: (r2)* -> [model_2 translate] -> (r7 numeric)* -> [tool_2 assign] -> (r8 categorical)*
//            -> [model_1 generate]~ -> (r9 language)* -> [tool_3 match] -> (r10 label language)*
import type { ClusterName, Example, TopicState } from "../shared/types";
import { callModelJson, chunk, pool } from "./llm";
import { getState, job, setState } from "./store";

/** Fixed semantic axes that model_2 scores each input on (the embedding space of r7). */
export const AXES = [
  "arithmetic or numeric calculation",
  "logical or deductive reasoning",
  "factual recall: geography",
  "factual recall: history",
  "factual recall: literature or arts",
  "programming or code",
  "databases or data",
  "computer science concepts",
  "creative writing",
  "naming or branding",
  "summarisation",
  "open-ended explanation",
];

/** [model_2 translate]: each example → a numeric vector over AXES (0..1). */
export async function translateEmbeddings_model2(examples: Example[]): Promise<Record<string, number[]>> {
  const out: Record<string, number[]> = {};
  await pool(chunk(examples, 15), 3, async (batch) => {
    const ids = batch.map((e) => e.id);
    const res = await callModelJson(
      {
        role: "model_2",
        system: "You are an embedding model. You map text to numeric feature vectors. Reply with JSON only.",
        prompt:
          `Score how strongly each input relates to each of these ${AXES.length} axes, from 0 to 1:\n` +
          AXES.map((a, i) => `${i}. ${a}`).join("\n") +
          `\n\nReturn JSON: [{"id": string, "vector": number[${AXES.length}]}].\n\n` +
          batch.map((e) => `- id ${e.id}: ${e.input}`).join("\n"),
      },
      (v) => {
        if (!Array.isArray(v)) throw new Error("expected array");
        const map: Record<string, number[]> = {};
        for (const x of v as { id: string; vector: unknown }[]) {
          if (!ids.includes(x.id)) continue;
          if (!Array.isArray(x.vector) || x.vector.length !== AXES.length || !x.vector.every((n) => typeof n === "number"))
            throw new Error(`bad vector for ${x.id}`);
          map[x.id] = (x.vector as number[]).map((n) => Math.max(0, Math.min(1, n)));
        }
        const missing = ids.filter((id) => !map[id]);
        if (missing.length) throw new Error(`missing ids ${missing.join(",")}`);
        return map;
      },
    );
    Object.assign(out, res);
  });
  return out;
}

/** [tool_2 assign]: deterministic k-means (k-means++ init with a seeded RNG). */
export function assignClusters_tool2(vectors: Record<string, number[]>, k?: number): Record<string, number> {
  const ids = Object.keys(vectors).sort();
  const X = ids.map((id) => vectors[id]);
  if (X.length === 0) return {};
  const K = Math.max(1, Math.min(k ?? Math.min(5, Math.ceil(X.length / 3)), X.length));
  let seed = 42;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const d2 = (a: number[], b: number[]) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
  const centroids: number[][] = [X[Math.floor(rnd() * X.length)]];
  while (centroids.length < K) {
    const dists = X.map((x) => Math.min(...centroids.map((c) => d2(x, c))));
    const total = dists.reduce((a, b) => a + b, 0);
    let r = rnd() * total;
    let idx = 0;
    for (; idx < dists.length - 1 && r > dists[idx]; idx++) r -= dists[idx];
    centroids.push(X[idx]);
  }
  let assign = new Array(X.length).fill(0);
  for (let iter = 0; iter < 50; iter++) {
    const next = X.map((x) => {
      let best = 0;
      centroids.forEach((c, ci) => d2(x, c) < d2(x, centroids[best]) && (best = ci));
      return best;
    });
    const changed = next.some((v, i) => v !== assign[i]);
    assign = next;
    for (let c = 0; c < K; c++) {
      const members = X.filter((_, i) => assign[i] === c);
      if (members.length) centroids[c] = members[0].map((_, d) => members.reduce((s, m) => s + m[d], 0) / members.length);
    }
    if (!changed && iter > 0) break;
  }
  // renumber clusters densely 0..n-1
  const used = [...new Set(assign)];
  return Object.fromEntries(ids.map((id, i) => [id, used.indexOf(assign[i])]));
}

/** [model_1 generate]~: a short distinct name + description per cluster (r9). */
export async function generateClusterNames_model1(
  examples: Example[],
  clusters: Record<string, number>,
): Promise<ClusterName[]> {
  const ks = [...new Set(Object.values(clusters))].sort((a, b) => a - b);
  const block = ks
    .map((k) => `Cluster ${k}:\n` + examples.filter((e) => clusters[e.id] === k).map((e) => `  - ${e.input}`).join("\n"))
    .join("\n\n");
  return callModelJson(
    {
      role: "model_1",
      system: "You name clusters of user requests as topics. Reply with JSON only.",
      prompt:
        `Give each cluster a short, distinct topic name (1-3 words, Title Case) and a one-sentence description.\n` +
        `Return JSON: [{"cluster": number, "name": string, "description": string}] with one entry per cluster.\n\n${block}`,
    },
    (v) => {
      if (!Array.isArray(v)) throw new Error("expected array");
      const arr = (v as ClusterName[]).filter((x) => ks.includes(x.cluster));
      if (arr.length !== ks.length) throw new Error("one entry per cluster required");
      const names = arr.map((x) => String(x.name).trim());
      if (new Set(names).size !== names.length) throw new Error("names must be distinct");
      if (names.some((n) => !n || n.split(/\s+/).length > 5)) throw new Error("names must be 1-3 words");
      return arr.map((x) => ({ cluster: x.cluster, name: String(x.name).trim(), description: String(x.description ?? "") }));
    },
  );
}

/** [tool_3 match]: attach each example's cluster name as its topic label (r10). */
export function matchTopicLabels_tool3(clusters: Record<string, number>, names: ClusterName[]): Record<string, string> {
  const byCluster = new Map(names.map((n) => [n.cluster, n.name]));
  return Object.fromEntries(Object.entries(clusters).map(([id, c]) => [id, byCluster.get(c) ?? `Cluster ${c}`]));
}

export async function runProcess2() {
  const j = job("process2");
  try {
    const { examples } = getState();
    j.step("model_2 translate: embedding inputs", 0.1);
    const embeddings = await translateEmbeddings_model2(examples);
    j.step("tool_2 assign: clustering", 0.5);
    const clusters = assignClusters_tool2(embeddings);
    j.step("model_1 generate: naming clusters", 0.6);
    const clusterNames = await generateClusterNames_model1(examples, clusters);
    j.step("tool_3 match: labelling inputs", 0.95);
    const topicLabels = matchTopicLabels_tool3(clusters, clusterNames);
    const topics: TopicState = { embeddings, axes: AXES, clusters, clusterNames, topicLabels };
    setState({ topics });
    j.done();
  } catch (e) {
    j.fail(e);
  }
}
