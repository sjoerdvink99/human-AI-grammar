/**
 * model_3 generate~: thread_hierarchy_1 -> thread_labels.
 * Recursive bottom-up summarization: leaf threads are labelled from their citing sentences,
 * parent threads from their children's labels plus a few representative sentences.
 * One prompt type; one model call per hierarchy level (all threads of that level batched).
 */
import type { CitationContext, ThreadNode } from '../types.js';
import { callModel, parseJsonLoose } from '../model/provider.js';
import { tokenize } from '../model/embeddings.js';

export const LABEL_SYSTEM =
  'You summarize clusters of citing sentences from scientific papers into short research-thread labels. ' +
  'Answer with JSON only.';

export function labelPrompt(items: { id: string; childLabels: string[]; sentences: string[] }[]): string {
  const blocks = items
    .map(
      (it) =>
        `### Thread ${it.id}\n` +
        (it.childLabels.length ? `Sub-threads:\n${it.childLabels.map((l) => `- ${l}`).join('\n')}\n` : '') +
        `Citing sentences:\n${it.sentences.map((s) => `- ${s}`).join('\n')}`,
    )
    .join('\n\n');
  return `Each thread below is a cluster of sentences in which scientific papers cite prior work.
For each thread, write a label that summarizes the shared research problem, idea or finding the sentences
describe, as a concise statement scholars would use as an outline heading.

Rules:
- 6 to 16 words, a single sentence fragment, no trailing period.
- Describe the research content, not the papers ("Crowdsourcing improves label quality at low cost", not "Papers about crowdsourcing").
- Do not mention citation numbers, author names or the word "thread".
- When sub-threads are listed, the label must generalize over all of them.
- Sibling threads should get clearly distinguishable labels.

${blocks}

Return a JSON object mapping each thread id to its label, e.g. {"${items[0]?.id ?? 't.1'}": "..."}.`;
}

function valid(label: unknown): label is string {
  return typeof label === 'string' && label.trim().length >= 3 && label.length <= 160;
}

function keywordFallback(sentences: string[]): string {
  const counts = new Map<string, number>();
  for (const s of sentences) for (const w of new Set(tokenize(s))) if (!/^\d/.test(w)) counts.set(w, (counts.get(w) || 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([w]) => w)
    .join(', ');
}

export async function labelThreads(
  root: ThreadNode,
  contexts: Record<string, CitationContext>,
  log: (m: string) => void,
): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  const byLevel = new Map<number, ThreadNode[]>();
  const walk = (n: ThreadNode) => {
    if (n.level > 0) {
      if (!byLevel.has(n.level)) byLevel.set(n.level, []);
      byLevel.get(n.level)!.push(n);
    }
    n.children.forEach(walk);
  };
  walk(root);
  // bottom-up: deepest level first, so parents can use children's labels
  for (const level of [...byLevel.keys()].sort((a, b) => b - a)) {
    const nodes = byLevel.get(level)!;
    const items = nodes.map((n) => ({
      id: n.id,
      childLabels: n.children.map((c) => labels.get(c.id)!).filter(Boolean),
      sentences: n.contextIds.slice(0, n.children.length ? 4 : 8).map((id) => contexts[id].text.slice(0, 400)),
    }));
    log(`labelling ${items.length} level-${level} threads`);
    let pending = items;
    for (let attempt = 0; attempt < 2 && pending.length; attempt++) {
      for (let i = 0; i < pending.length; i += 20) {
        const chunk = pending.slice(i, i + 20);
        try {
          const out = parseJsonLoose<Record<string, unknown>>(
            await callModel({ role: 'model_3', system: LABEL_SYSTEM, prompt: labelPrompt(chunk) }),
          );
          for (const it of chunk) if (valid(out[it.id])) labels.set(it.id, String(out[it.id]).trim().replace(/\.$/, ''));
        } catch (e) {
          log(`model_3 call failed: ${(e as Error).message.slice(0, 120)}`);
        }
      }
      pending = pending.filter((it) => !labels.has(it.id));
    }
    for (const it of pending) labels.set(it.id, keywordFallback(it.sentences)); // validated fallback
  }
  return labels;
}
