import type { Edge, Node } from '@xyflow/react';
import type { NodeKind, ModelSettings } from './types';

export const defaultSettings = (): ModelSettings => ({ models: ['haiku'], n: 1, system: '' });

export const NODE_LABELS: Record<NodeKind, string> = {
  textfields: 'Text Fields',
  tabular: 'Table',
  prompt: 'Prompt',
  chat: 'Chat Turn',
  inspect: 'Inspect',
  simpleeval: 'Simple Evaluator',
  codeeval: 'Code Evaluator',
  llmscorer: 'LLM Scorer',
  llmextract: 'LLM Extractor',
  split: 'Split',
  vis: 'Plot',
};

export function defaultData(kind: NodeKind): any {
  const label = NODE_LABELS[kind];
  switch (kind) {
    case 'textfields':
      return { label, fields: [''] };
    case 'tabular':
      return { label, columns: ['question', 'expected'], rows: [['', '']] };
    case 'prompt':
      return { label, template: '', settings: defaultSettings() };
    case 'chat':
      return { label, history: [{ role: 'user', content: '' }, { role: 'assistant', content: '' }], template: '', settings: defaultSettings() };
    case 'inspect':
      return { label, settings: { layout: 'grouped', groupBy: '', filter: '' } };
    case 'simpleeval':
      return { label, spec: { operator: 'contains', value: '', caseSensitive: false, negate: false } };
    case 'codeeval':
      return {
        label,
        language: 'javascript',
        code: '// response = { text, prompt, vars, metavars, model }\n// return a number (or true/false)\nfunction evaluate(response) {\n  return response.text.length;\n}\n',
      };
    case 'llmscorer':
      return { label, criteria: 'How helpful and accurate is the response?', min: 1, max: 10, model: 'haiku' };
    case 'llmextract':
      return { label, instruction: 'Extract the number of items the response lists.', model: 'haiku' };
    case 'split':
      return { label, spec: { mode: 'list_items', pattern: '' } };
    case 'vis':
      return { label, settings: { chart: 'bar', groupBy: '', colorBy: '' } };
  }
}

let counter = 0;
export const newId = (kind: string) => `${kind}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** a starter flow that exercises P1, P2, P4/P10, P5, P7 */
export function exampleFlow(): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = [
    { id: 'tf', type: 'textfields', position: { x: 0, y: 40 }, data: { label: 'Animals', fields: ['cat', 'octopus', 'hummingbird'] } },
    {
      id: 'p',
      type: 'prompt',
      position: { x: 330, y: 0 },
      data: {
        label: 'Fact prompt',
        template: 'Tell me one surprising fact about the {animal} in one sentence.',
        settings: { models: ['haiku'], n: 2, system: '' },
      },
    },
    { id: 'ins', type: 'inspect', position: { x: 740, y: -60 }, data: { label: 'Inspect', settings: { layout: 'grouped', groupBy: 'animal', filter: '' } } },
    {
      id: 'se',
      type: 'simpleeval',
      position: { x: 740, y: 330 },
      data: { label: 'Mentions the animal', spec: { operator: 'contains', value: '{animal}', caseSensitive: false, negate: false } },
    },
    {
      id: 'ce',
      type: 'codeeval',
      position: { x: 330, y: 420 },
      data: { label: 'Word count', language: 'javascript', code: 'function evaluate(response) {\n  return response.text.split(/\\s+/).filter(Boolean).length;\n}\n' },
    },
    { id: 'vis', type: 'vis', position: { x: 1120, y: 330 }, data: { label: 'Plot', settings: { chart: 'strip', groupBy: 'animal', colorBy: '$model' } } },
  ];
  const edges: Edge[] = [
    { id: 'e1', source: 'tf', target: 'p', targetHandle: 'animal', sourceHandle: 'out' },
    { id: 'e2', source: 'p', target: 'ins', targetHandle: 'in', sourceHandle: 'out' },
    { id: 'e3', source: 'p', target: 'se', targetHandle: 'in', sourceHandle: 'out' },
    { id: 'e4', source: 'p', target: 'ce', targetHandle: 'in', sourceHandle: 'out' },
    { id: 'e5', source: 'ce', target: 'vis', targetHandle: 'in', sourceHandle: 'out' },
  ];
  return { nodes, edges };
}
