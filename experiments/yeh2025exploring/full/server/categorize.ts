// Process 2: tool_3 assign → model_2 generate~ (cluster naming).
import { z } from 'zod';
import { callModel } from './llm.js';
import { assignClusters } from './cluster.js';

export function clusterDataset(embeddings: number[][]): number[] {
  return assignClusters(embeddings); // tool_3 assign → cluster_ids_1
}

/** model_2: name each cluster from sample sentences. Returns category_labels_1 (index = cluster id). */
export async function nameClusters(texts: string[], clusterIds: number[]): Promise<string[]> {
  const k = Math.max(...clusterIds) + 1;
  const groups = Array.from({ length: k }, (_, c) => texts.filter((_, i) => clusterIds[i] === c));
  const prompt = groups
    .map((g, c) => `Cluster ${c} (${g.length} sentences):\n${g.slice(0, 12).map((t) => `- ${t}`).join('\n')}`)
    .join('\n\n');
  const schema = z.object({ labels: z.array(z.string().min(1).max(40)).length(k) });
  const res = await callModel({
    label: 'model_2 name clusters',
    system:
      'You name clusters of sentences from a text dataset so a practitioner can explore it. ' +
      'Give each cluster a distinct, specific category name of 1-4 words in Title Case that describes what its sentences have in common. ' +
      'Output {"labels": [name for cluster 0, name for cluster 1, ...]}.',
    prompt: `${prompt}\n\nReturn exactly ${k} labels in cluster order.`,
    schema,
  });
  // enforce distinct names
  const seen = new Map<string, number>();
  return res.labels.map((l) => {
    const name = l.trim();
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return n > 1 ? `${name} ${n}` : name;
  });
}
