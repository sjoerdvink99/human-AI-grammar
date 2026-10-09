// Artboard canvas: source_view, responsive_view, branched_view, artboard_views.
import { useState } from 'react';
import { useStore } from '../state/store';
import { ChartView } from '../render/ChartView';
import { DEVICE_PRESETS } from '../data/devices';
import type { Artboard, Device } from '../types';

const MAX_H = 360;

function ArtboardCard({ ab }: { ab: Artboard }) {
  const data = useStore((s) => s.dataset)!;
  const activeId = useStore((s) => s.activeId);
  const setActive = useStore((s) => s.setActive);
  const toggleLock = useStore((s) => s.toggleLock);
  const explore = useStore((s) => s.explore);
  const remove = useStore((s) => s.removeArtboard);
  const manualEdit = useStore((s) => s.manualEdit);
  const loading = useStore((s) => s.exploration?.loading && s.exploration.artboardId === ab.id);
  const active = ab.id === activeId;
  const scale = Math.min(1, MAX_H / ab.design.height, 720 / ab.design.width);

  return (
    <div className={`artboard ${active ? 'active' : ''} kind-${ab.kind}`} onMouseDown={() => !active && setActive(ab.id)}>
      <div className="artboard-head">
        <div>
          <strong>{ab.name}</strong>
          <span className="muted">
            {' '}
            {ab.device.width}×{ab.device.height}
            {ab.versions.length > 0 && ` · v${ab.versions.length + 1}`}
          </span>
        </div>
        <div className="artboard-actions">
          <button
            className={`btn small lock ${ab.locked ? 'locked' : ''}`}
            title={ab.locked ? 'Locked: edits from other artboards do not propagate here' : 'Unlocked: receives propagated edits'}
            onClick={(e) => {
              e.stopPropagation();
              toggleLock(ab.id);
            }}
          >
            {ab.locked ? '🔒 Locked' : 'Unlocked'}
          </button>
          <button className="btn small" disabled={!!loading} onClick={() => explore(ab.id)}>
            {loading ? 'Searching…' : 'Suggest designs'}
          </button>
          {ab.kind !== 'source' && (
            <button className="icon" title="Delete artboard" onClick={() => confirm(`Delete ${ab.name}?`) && remove(ab.id)}>
              ×
            </button>
          )}
        </div>
      </div>
      <div className="device-frame">
        <ChartView
          design={ab.design}
          data={data}
          scale={scale}
          interactive={active}
          onAnnotationMove={(id, dx, dy) => manualEdit({ target: `annotation#${id}`, property: 'offset', value: { dx, dy } })}
        />
      </div>
      {active && <div className="hint">Active artboard · drag annotation text to reposition</div>}
    </div>
  );
}

function NewArtboard() {
  const createArtboard = useStore((s) => s.createArtboard);
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState<Device>({ name: 'Custom', kind: 'custom', width: 360, height: 640 });
  if (!open)
    return (
      <button className="new-artboard" onClick={() => setOpen(true)}>
        + Responsive artboard
      </button>
    );
  const go = (d: Device) => {
    setOpen(false);
    createArtboard(d);
  };
  return (
    <div className="new-artboard-dialog">
      <h4>Target screen</h4>
      {DEVICE_PRESETS.slice(1).map((d) => (
        <button key={d.name} className="btn block" onClick={() => go(d)}>
          {d.name} <span className="muted">{d.width}×{d.height}</span>
        </button>
      ))}
      <div className="row">
        <input type="number" value={custom.width} onChange={(e) => setCustom({ ...custom, width: Number(e.target.value) })} />
        ×
        <input type="number" value={custom.height} onChange={(e) => setCustom({ ...custom, height: Number(e.target.value) })} />
        <button className="btn small" onClick={() => go({ ...custom, name: `Custom ${custom.width}×${custom.height}` })}>
          Add
        </button>
      </div>
      <button className="btn small ghost" onClick={() => setOpen(false)}>
        Cancel
      </button>
      <p className="muted">Constraints from the Recommendations panel apply to the search.</p>
    </div>
  );
}

export function Canvas() {
  const artboards = useStore((s) => s.artboards);
  const data = useStore((s) => s.dataset);
  if (!data || !artboards.length)
    return (
      <div className="canvas empty">
        <div>
          <h2>Start by authoring a visualization</h2>
          <p>Pick a dataset and chart settings on the left, then press “Create visualization”.</p>
        </div>
      </div>
    );
  return (
    <div className="canvas">
      {artboards.map((ab) => (
        <ArtboardCard key={ab.id} ab={ab} />
      ))}
      <NewArtboard />
    </div>
  );
}
