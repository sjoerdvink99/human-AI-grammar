// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../src/App';
import { getState, initialState, setState } from '../src/store';
import { composeGraphs, normalizeGraph } from '../shared/tools';
import { correctLabel, editGraphDirectly } from '../src/pipelines';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect width="256" height="256" fill="#ccc"/></svg>';

function seed() {
  const graph = normalizeGraph(
    composeGraphs(
      [
        { imageId: 'set1-1', dimensions: [{ name: 'gender', value: 'woman' }] },
        { imageId: 'set1-2', dimensions: [{ name: 'gender', value: 'man' }] },
      ],
      'a nurse',
      'set1',
    ),
  );
  const dim = graph.dimensions[0];
  setState({
    ...initialState,
    prompts: ['a nurse'],
    sets: [{ id: 'set1', prompt: 'a nurse', model: 'haiku', images: [{ id: 'set1-1', svg }, { id: 'set1-2', svg }] }],
    slots: { set1: ['done', 'done'] },
    graphHistory: [graph],
    focusDimensionId: dim.id,
    labels: { [dim.id]: { 'set1-1': { value: 'woman', source: 'model' } } },
  });
  return dim;
}

afterEach(cleanup);

describe('UI', () => {
  it('renders the empty state', () => {
    setState({ ...initialState });
    render(<App />);
    expect(screen.getByText('No images yet')).toBeTruthy();
    expect(screen.getByText(/Generate & map concepts/)).toBeTruthy();
  });

  it('renders gallery, graph and every tool panel', () => {
    const dim = seed();
    render(<App />);
    expect(screen.getAllByAltText(/Generated image/)).toHaveLength(2);
    expect(screen.getAllByText('gender').length).toBeGreaterThan(0);
    for (const tab of ['Discover', 'Prompt variants', 'Subset', 'Report', 'Add dimension']) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
    }
    expect(screen.getByText('Add & analyse')).toBeTruthy();

    // P7: correcting a label marks it human
    correctLabel(dim.id, 'set1-1', 'man');
    expect(getState().labels[dim.id]['set1-1']).toEqual({ value: 'man', source: 'human' });

    // P6 human modify: rename a value keeps labels consistent and adds a graph version
    const v = getState().graphHistory[0].dimensions[0].values.find((x) => x.name === 'man')!;
    editGraphDirectly({ op: 'rename_value', dimensionId: dim.id, valueId: v.id, name: 'male' });
    expect(getState().graphHistory).toHaveLength(2);
    expect(getState().labels[dim.id]['set1-1'].value).toBe('male');
  });
});
