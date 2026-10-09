import type { Region } from '../types';

/** P2 human modify: edit regions_1 → regions_2 (the timeline also supports dragging the selected region's edges). */
export function RegionEditor({ regions, selectedId, playhead, duration, canUndo, onChange, onUndo, onSelect }: {
  regions: Region[];
  selectedId: string | null;
  playhead: number;
  duration: number;
  canUndo: boolean;
  onChange: (regions: Region[], select?: string) => void;
  onUndo: () => void;
  onSelect: (id: string) => void;
}) {
  const idx = regions.findIndex((r) => r.id === selectedId);
  const r = idx >= 0 ? regions[idx] : null;
  const newId = () => `r-${Math.random().toString(36).slice(2, 9)}`;
  const update = (patch: Partial<Region>) =>
    r && onChange(regions.map((x) => (x.id === r.id ? { ...x, ...patch } : x)));

  const split = () => {
    if (!r) return;
    const at = playhead > r.start + 0.3 && playhead < r.end - 0.3 ? playhead : (r.start + r.end) / 2;
    const b: Region = { id: newId(), name: r.name + 'b', start: at, end: r.end };
    onChange(regions.flatMap((x) => (x.id === r.id ? [{ ...x, name: r.name + 'a', end: at }, b] : [x])), r.id);
  };
  const mergeNext = () => {
    if (!r || idx >= regions.length - 1) return;
    const n = regions[idx + 1];
    onChange(regions.filter((x) => x.id !== n.id).map((x) => (x.id === r.id ? { ...x, end: n.end } : x)), r.id);
  };
  const remove = () => r && onChange(regions.filter((x) => x.id !== r.id));
  const add = () => {
    const start = Math.min(playhead, Math.max(0, duration - 1));
    const nr: Region = { id: newId(), name: `Phrase ${regions.length + 1}`, start, end: Math.min(duration, start + 4) };
    onChange([...regions, nr], nr.id);
  };

  return (
    <div className="editor">
      <div className="row">
        <button onClick={add}>+ Region at playhead</button>
        <button disabled={!canUndo} onClick={onUndo}>Undo</button>
      </div>
      {!r && <p className="muted">Select a region on the timeline to edit it. Drag its dark handles to move its edges.</p>}
      {r && (
        <>
          <label>Name <input value={r.name} onChange={(e) => update({ name: e.target.value })} /></label>
          <div className="row">
            <label>Start <input type="number" step={0.05} value={r.start.toFixed(2)}
              onChange={(e) => { const v = Number(e.target.value); if (v < r.end - 0.3 && v >= 0) update({ start: v }); }} /></label>
            <label>End <input type="number" step={0.05} value={r.end.toFixed(2)}
              onChange={(e) => { const v = Number(e.target.value); if (v > r.start + 0.3 && v <= duration) update({ end: v }); }} /></label>
          </div>
          <div className="row">
            <button onClick={split}>Split {playhead > r.start && playhead < r.end ? 'at playhead' : 'in half'}</button>
            <button onClick={mergeNext} disabled={idx >= regions.length - 1}>Merge with next</button>
            <button className="danger" onClick={remove}>Delete</button>
          </div>
        </>
      )}
      <ol className="region-list">
        {regions.map((x) => (
          <li key={x.id} className={x.id === selectedId ? 'sel' : ''} onClick={() => onSelect(x.id)}>
            {x.name} <span className="muted">{x.start.toFixed(1)}–{x.end.toFixed(1)} s</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
