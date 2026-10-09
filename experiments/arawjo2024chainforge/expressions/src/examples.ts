// Starter flows, one per main mode of the application. They only pre-fill the canvas; every step still
// happens through the same nodes.
import type { Edge } from '@xyflow/react';
import { DEFAULT_DATA, type AnyNode, type NodeType } from './store';

type Spec = { nodes: [string, NodeType, number, number, Record<string, unknown>?][]; edges: [string, string, string, string][] };

function build(spec: Spec): { nodes: AnyNode[]; edges: Edge[] } {
  return {
    nodes: spec.nodes.map(([id, type, x, y, data]) => ({ id, type, position: { x, y }, data: { ...DEFAULT_DATA[type](), ...data } as Record<string, unknown> })),
    edges: spec.edges.map(([source, sourceHandle, target, targetHandle]) => ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle })),
  };
}

export const EXAMPLES: Record<string, () => { nodes: AnyNode[]; edges: Edge[] }> = {
  'Compare prompts and models (evaluate + plot)': () =>
    build({
      nodes: [
        ['tf', 'textFields', 40, 80, { values: ['a haiku', 'a limerick'] }],
        ['tf2', 'textFields', 40, 330, { values: ['the ocean', 'coffee'] }],
        ['p', 'prompt', 440, 120, { template: 'Write {form} about {topic}. Reply with the poem only.', settings: { models: ['haiku', 'sonnet'], n: 1, systemPrompt: '' } }],
        ['ev', 'simpleEval', 860, 80, { rule: { operator: 'contains', value: '{topic}', caseSensitive: false } }],
        ['cv', 'codeEval', 860, 330, { code: `// Number of lines in the poem\nfunction evaluate(response) {\n  return response.text.trim().split('\\n').filter(l => l.trim()).length;\n}\n` }],
        ['vis', 'vis', 1340, 60, { settings: { evaluator: '', groupBy: 'form', colorBy: 'model' } }],
        ['vis2', 'vis', 1340, 420, { settings: { evaluator: '', groupBy: 'model', colorBy: '' } }],
        ['ins', 'inspector', 440, 720],
      ],
      edges: [
        ['tf', 'out', 'p', 'var:form'],
        ['tf2', 'out', 'p', 'var:topic'],
        ['p', 'out', 'ev', 'responses'],
        ['p', 'out', 'cv', 'responses'],
        ['ev', 'out', 'vis', 'responses'],
        ['cv', 'out', 'vis2', 'responses'],
        ['p', 'out', 'ins', 'responses'],
      ],
    }),
  'Benchmark with ground truth': () =>
    build({
      nodes: [
        [
          't',
          'table',
          40,
          80,
          {
            table: {
              columns: ['question', 'answer'],
              rows: [
                ['What is the capital of Australia?', 'Canberra'],
                ['How many legs does a spider have?', '8'],
                ['Which planet is known as the Red Planet?', 'Mars'],
                ['What is 17 * 3?', '51'],
              ],
            },
          },
        ],
        ['p', 'prompt', 560, 80, { template: 'Answer with only the answer, no explanation.\n\n{question}', settings: { models: ['haiku'], n: 1, systemPrompt: '' } }],
        ['gt', 'groundTruth', 980, 80, { rule: { column: 'answer', operator: 'contains', normalize: true } }],
        ['vis', 'vis', 1380, 80, { settings: { evaluator: '', groupBy: 'question', colorBy: '' } }],
      ],
      edges: [
        ['t', 'col:question', 'p', 'var:question'],
        ['p', 'out', 'gt', 'responses'],
        ['gt', 'out', 'vis', 'responses'],
      ],
    }),
  'Nested templates': () =>
    build({
      nodes: [
        ['animals', 'textFields', 40, 80, { values: ['cats', 'octopuses'] }],
        ['inner', 'textFields', 420, 80, { values: ['Tell me a fun fact about {animal}.', 'Explain to a child how {animal} sleep.'] }],
        ['p', 'prompt', 820, 80, { template: '{task}\nKeep it under 40 words.', settings: { models: ['haiku'], n: 1, systemPrompt: '' } }],
        ['ins', 'inspector', 1240, 80, { settings: { mode: 'grouped', groupBy: 'animal', filter: '', showEvals: true } }],
      ],
      edges: [
        ['animals', 'out', 'inner', 'var:animal'],
        ['inner', 'out', 'p', 'var:task'],
        ['p', 'out', 'ins', 'responses'],
      ],
    }),
  'LLM scoring, value extraction, chaining and chat': () =>
    build({
      nodes: [
        ['tf', 'textFields', 40, 80, { values: ['a used bicycle', 'a cup of coffee in Paris'] }],
        ['p', 'prompt', 420, 80, { template: 'Estimate the price in euros of {item}. Give a short justification and the number.', settings: { models: ['haiku'], n: 2, systemPrompt: '' } }],
        ['sc', 'llmScorer', 860, 0, { prompt: 'How well justified is the estimate? 1 = no justification, 10 = clear reasoning.' }],
        ['ex', 'llmExtractor', 860, 300, { prompt: 'The estimated price in euros (a single number; use the midpoint for a range).' }],
        ['vis', 'vis', 1300, 0, { settings: { evaluator: '', groupBy: 'item', colorBy: '' } }],
        ['vis2', 'vis', 1300, 360, { settings: { evaluator: '', groupBy: 'item', colorBy: '' } }],
        ['p2', 'prompt', 420, 560, { template: 'Summarise this estimate in one sentence:\n\n{estimate}', settings: { models: ['haiku'], n: 1, systemPrompt: '' } }],
        ['chat', 'chatTurn', 860, 820, { template: 'Now give the price in US dollars.', sameModel: true }],
      ],
      edges: [
        ['tf', 'out', 'p', 'var:item'],
        ['p', 'out', 'sc', 'responses'],
        ['p', 'out', 'ex', 'responses'],
        ['sc', 'out', 'vis', 'responses'],
        ['ex', 'out', 'vis2', 'responses'],
        ['p', 'out', 'p2', 'var:estimate'],
        ['p', 'out', 'chat', 'responses'],
      ],
    }),
};
