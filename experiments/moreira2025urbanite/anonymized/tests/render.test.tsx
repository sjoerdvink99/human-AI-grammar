// Render smoke test: every view renders from a populated state without throwing.
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { App } from '../src/App.tsx';
import { composeSubgraph, insertStep } from '../src/lib/graph.ts';

function withState(state: unknown) {
  const store: Record<string, string> = { 'system-x-plan-v1': JSON.stringify(state) };
  (globalThis as any).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => (store[k] = v) };
  return renderToString(<App />);
}
const r5 = { nodes: [{ id: 'a', title: 'Filter online' }, { id: 'b', title: 'Aggregate' }], edges: [{ from: 'a', to: 'b' }], columns: ['region', 'units'] };
const dataset = { name: 'd.csv', columns: ['region', 'units'], rows: [['N', '3']] };
const base = { dataset, r1: 'q', r2: ['goal'], r3: { objective: 'o', dataset_columns: ['region'], referenced_columns: ['region'], operations: ['x'], expected_output: 'y', open_questions: [] }, r4: { value: 'ready', reasons: [] }, r20: ['Add: something'], r17: '' };

describe('views render', () => {
  it('proposal review', () => {
    const html = withState({ ...base, proposal: { r5, decomposition: { steps: [{ id: 'a', title: 'Filter online', instruction: 'i', depends_on: [] }, { id: 'b', title: 'Aggregate', instruction: 'j', depends_on: ['a'] }] } }, r6: [], r8: null, steps: {}, selectedStep: null });
    expect(html).toContain('Compose workflow');
  });
  it('workflow + step detail + versions', () => {
    const g1 = composeSubgraph(r5, ['a', 'b']);
    const { graph } = insertStep(g1, { title: 'New', instruction: 'n', depends_on: ['a'], rationale: '' });
    const html = withState({ ...base, proposal: null, r6: [{ a: 'i', b: 'j' }], r8: graph, steps: { b: { r15: ['j'], r16: ["SELECT region FROM data WHERE units > 2"] } }, selectedStep: 'b' });
    expect(html).toContain('Workflow versions');
    expect(html).toContain('Extract parameters');
    expect(html).toContain('Ask about this step');
  });
});
