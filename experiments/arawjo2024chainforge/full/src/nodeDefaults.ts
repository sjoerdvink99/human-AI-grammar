import type { Edge, Node } from '@xyflow/react';
import { newLLM } from './nodes/common';
import { JS_DEFAULT } from './nodes/EvalNodes';
import { uid } from './lib/flow';

export const NODE_LABELS: Record<string, string> = {
  textfields: 'TextFields',
  tabular: 'Tabular Data',
  prompt: 'Prompt',
  chat: 'Chat Turn',
  simpleEval: 'Simple Evaluator',
  codeEval: 'Code Evaluator',
  llmScorer: 'LLM Scorer',
  llmExtract: 'LLM Extractor',
  vis: 'Vis',
  inspect: 'Inspect',
};

export function defaultData(type: string): Record<string, unknown> {
  switch (type) {
    case 'textfields': return { fields: [''] };
    case 'tabular': return { columns: ['question', 'Expected'], rows: [{ question: '', Expected: '' }] };
    case 'prompt': return { template: '', llms: [newLLM('haiku')], n: 1 };
    case 'chat': return { template: '', llms: [newLLM('haiku')], n: 1, continueSameModel: true };
    case 'simpleEval': return { rule: { op: 'contains', compareTo: 'value', value: '', variable: '', caseSensitive: false, negate: false } };
    case 'codeEval': return { language: 'javascript', code: JS_DEFAULT };
    case 'llmScorer': return { prompt: 'Rate how helpful the response is on a scale of 1 (not helpful) to 10 (very helpful).', llm: newLLM('haiku', 'scorer') };
    case 'llmExtract': return { prompt: 'Extract the single number mentioned in the text. Reply with only the number, digits only.', llm: newLLM('haiku', 'extractor') };
    case 'inspect': return { inspection: { layout: 'grouped', groupBy: ['LLM'], tableRow: '', tableCol: 'LLM', evalKey: '' } };
    default: return {};
  }
}

export function makeNode(type: string, position: { x: number; y: number }, existing: Node[], data: Record<string, unknown> = {}): Node {
  const label = NODE_LABELS[type] ?? type;
  const used = new Set(existing.map((n) => n.data?.name));
  let name = label, k = 2;
  while (used.has(name)) name = `${label} ${k++}`;
  return { id: uid('n'), type, position, data: { name, ...defaultData(type), ...data } };
}

const e = (source: string, target: string, targetHandle: string): Edge => ({ id: uid('e'), source, target, sourceHandle: 'out', targetHandle });

export function exampleBasic(): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = [];
  const add = (type: string, x: number, y: number, data: Record<string, unknown>) => { const n = makeNode(type, { x, y }, nodes, data); nodes.push(n); return n; };
  const tf = add('textfields', 0, 60, { name: 'countries', fields: ['France', 'Japan', 'Brazil'] });
  const pr = add('prompt', 360, 0, {
    template: 'What is the capital of {country}? Answer in one sentence.',
    llms: [newLLM('haiku', 'haiku'), { ...newLLM('haiku', 'haiku-pirate'), system: 'You always talk like a pirate.' }],
  });
  const ev = add('simpleEval', 800, 0, { rule: { op: 'contains', compareTo: 'value', value: 'capital', variable: '', caseSensitive: false, negate: false } });
  const ins = add('inspect', 800, 360, {});
  return { nodes, edges: [e(tf.id, pr.id, 'country'), e(pr.id, ev.id, 'responses'), e(ev.id, ins.id, 'responses')] };
}

export function exampleGroundTruth(): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = [];
  const add = (type: string, x: number, y: number, data: Record<string, unknown>) => { const n = makeNode(type, { x, y }, nodes, data); nodes.push(n); return n; };
  const tab = add('tabular', 0, 0, {
    name: 'arithmetic benchmark',
    columns: ['question', 'Expected'],
    rows: [
      { question: 'What is 17 * 23?', Expected: '391' },
      { question: 'What is 144 / 12?', Expected: '12' },
      { question: 'What is 2 to the power of 10?', Expected: '1024' },
    ],
  });
  const pr = add('prompt', 470, 0, { template: '{question} Reply with only the number.', llms: [newLLM('haiku'), newLLM('sonnet')] });
  const ev = add('simpleEval', 900, 0, { name: 'correct', rule: { op: 'equals', compareTo: 'variable', value: '', variable: 'Expected', caseSensitive: false, negate: false } });
  const vis = add('vis', 900, 380, {});
  return { nodes, edges: [e(tab.id, pr.id, 'question'), e(pr.id, ev.id, 'responses'), e(ev.id, vis.id, 'responses')] };
}

export function exampleNested(): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = [];
  const add = (type: string, x: number, y: number, data: Record<string, unknown>) => { const n = makeNode(type, { x, y }, nodes, data); nodes.push(n); return n; };
  const topics = add('textfields', 0, 0, { name: 'topics', fields: ['cats', 'the ocean'] });
  const inner = add('textfields', 320, 0, { name: 'inner templates', fields: ['Write a haiku about {topic}.', 'Write a limerick about {topic}.'] });
  const pr = add('prompt', 660, 0, { template: '{task} Then give the title on the last line.', llms: [newLLM('haiku')] });
  const code = add('codeEval', 1080, 0, { name: 'length' });
  return { nodes, edges: [e(topics.id, inner.id, 'topic'), e(inner.id, pr.id, 'task'), e(pr.id, code.id, 'responses')] };
}

export const EXAMPLES: Record<string, () => { nodes: Node[]; edges: Edge[] }> = {
  'Basic comparison': exampleBasic,
  'Ground-truth benchmark': exampleGroundTruth,
  'Nested templates': exampleNested,
};
