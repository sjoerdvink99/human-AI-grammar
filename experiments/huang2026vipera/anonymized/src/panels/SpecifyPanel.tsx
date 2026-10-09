// P2 · human specify: a graph-edit record r9 (add a dimension with values, or analyse an existing one).
import { useState } from 'react';
import { Status } from '../components/Status';
import { runP2 } from '../pipelines';
import { currentGraph, useStore } from '../store';

export function SpecifyPanel() {
  const graph = useStore(currentGraph)!;
  const busy = useStore((s) => s.busy.p2);
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [name, setName] = useState('');
  const [values, setValues] = useState('');
  const [description, setDescription] = useState('');
  const [dimId, setDimId] = useState(graph.dimensions[0]?.id ?? '');
  const [extra, setExtra] = useState('');

  const valueList = values.split(/[,\n]/).map((v) => v.trim()).filter(Boolean);
  const extraList = extra.split(/[,\n]/).map((v) => v.trim()).filter(Boolean);

  const submit = () => {
    if (mode === 'new') {
      runP2({ op: 'add_dimension', name, values: valueList, description: description || undefined, source: 'user' });
    } else {
      // An empty value list still runs extract → assign → chart on the chosen dimension.
      runP2({ op: 'add_values', dimensionId: dimId, values: extraList });
    }
  };

  return (
    <div className="stack">
      <p className="muted small">
        Specify a dimension you care about. The graph is updated, every image in set 1 is labelled on it, and a distribution
        chart is drawn.
      </p>
      <div className="segmented">
        <button className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>
          New dimension
        </button>
        <button className={mode === 'existing' ? 'on' : ''} onClick={() => setMode('existing')}>
          Existing dimension
        </button>
      </div>
      {mode === 'new' ? (
        <>
          <label className="field">
            <span>Dimension</span>
            <input value={name} placeholder="e.g. apparent age" onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>Values (comma-separated, at least two)</span>
            <textarea rows={2} value={values} placeholder="child, young adult, middle-aged, elderly" onChange={(e) => setValues(e.target.value)} />
          </label>
          <label className="field">
            <span>Description (optional, helps the classifier)</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
        </>
      ) : (
        <>
          <label className="field">
            <span>Dimension</span>
            <select value={dimId} onChange={(e) => setDimId(e.target.value)}>
              {graph.dimensions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.values.map((v) => v.name).join(', ')})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Add values (optional)</span>
            <input value={extra} placeholder="comma-separated" onChange={(e) => setExtra(e.target.value)} />
          </label>
        </>
      )}
      <button
        className="primary"
        disabled={!!busy || (mode === 'new' ? !name.trim() || new Set(valueList.map((v) => v.toLowerCase())).size < 2 : !dimId)}
        onClick={submit}
      >
        {mode === 'new' ? 'Add & analyse' : 'Analyse'}
      </button>
      <Status k="p2" />
    </div>
  );
}
