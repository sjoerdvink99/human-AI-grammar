import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { DATASET } from '../shared/dataset.ts';
import { regexToGraph, mergeSequence, emptyGraph } from '../shared/constraints.ts';
import type { Generation } from '../shared/types.ts';
import { ExamplePanel } from '../src/components/ExamplePanel.tsx';
import { GraphEditor } from '../src/components/GraphEditor.tsx';
import { ForecastPanel } from '../src/components/ForecastPanel.tsx';
import { RangePanel } from '../src/components/RangePanel.tsx';
import { ExportPanel } from '../src/components/ExportPanel.tsx';
import { DatasetTable } from '../src/components/DatasetTable.tsx';

const input = DATASET[2];
const gen: Generation = {
  input, valid: true, issues: [], attempts: 1, states: [0, 8, 1, 11],
  segments: [{ text: 'The Eagle', state: 0 }, { text: 'is a', state: 8 }, { text: 'restaurant', state: 1 }, { text: '.', state: 11 }],
};
const graph = mergeSequence(regexToGraph('0 8 1 (9 2)* 11'), [0, 5, 11]);

describe('panels render', () => {
  it('all views', () => {
    const html = [
      renderToString(<DatasetTable rows={DATASET} selected="3" onSelect={() => {}} />),
      renderToString(<ExamplePanel input={input} generated={gen} generating={false} genError="" onRegenerate={() => {}} graph={graph} examples={[]} onAddExample={() => {}} />),
      renderToString(<GraphEditor versions={[{ graph: emptyGraph(), label: 'empty', source: 'init' }, { graph, label: 'x', source: 'regex' }]} current={1} onEdit={() => {}} onRevert={() => {}} />),
      renderToString(<ForecastPanel dataset={DATASET} graph={graph} version={2} rounds={[{ regex: '0 8 1 11', version: 2, inputs: [input], outputs: [gen, { ...gen, valid: false, issues: ['bad'] }] }]} setRounds={() => {}} />),
      renderToString(<RangePanel base={input} graph={graph} />),
      renderToString(<ExportPanel graph={graph} />),
    ].join('');
    expect(html).toContain('Explore alternatives');
    expect(html).toContain('controlled_generator.py');
    expect(html).toContain('0 (5 | 8 1 (9 2)*) 11');
  });
});
