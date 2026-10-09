// P6 · after editing the graph directly, select images (r27) and analyse them on the focused dimension.
import { Status } from '../components/Status';
import { runP6 } from '../pipelines';
import { currentGraph, setState, useStore } from '../store';

export function SubsetPanel() {
  const graph = useStore(currentGraph)!;
  const focus = useStore((s) => s.focusDimensionId);
  const subset = useStore((s) => s.subset);
  const sets = useStore((s) => s.sets);
  const busy = useStore((s) => s.busy.p6);
  const dim = graph.dimensions.find((d) => d.id === focus);

  return (
    <div className="stack">
      <p className="muted small">
        Edit the concept graph on the left (rename, add or remove values), tick images in the gallery, then label just those images
        on the chosen dimension.
      </p>
      <label className="field">
        <span>Dimension</span>
        <select value={focus ?? ''} onChange={(e) => setState({ focusDimensionId: e.target.value })}>
          {graph.dimensions.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      {dim && <p className="small">Values: {dim.values.map((v) => v.name).join(', ')}</p>}
      <div className="row">
        <span className="small">{subset.length} images selected</span>
        {sets.map((s, i) => (
          <button key={s.id} className="link small" onClick={() => setState({ subset: s.images.map((im) => im.id) })}>
            all of set {i + 1}
          </button>
        ))}
      </div>
      <button className="primary" disabled={!!busy || !subset.length || !dim} onClick={() => runP6()}>
        Label selected images
      </button>
      <Status k="p6" />
    </div>
  );
}
