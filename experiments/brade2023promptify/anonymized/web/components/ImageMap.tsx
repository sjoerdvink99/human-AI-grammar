// Processes 9-12, 16, 17: image map canvas (r31), cluster legend (r33), drag (r30_2), spacing (r34), prompt filter (r46), removal (r48).
import { useRef, useMemo } from 'react';
import type { Store } from '../state';
import { applySpacing, removeMarked, runMapAnalysis } from '../flows';
import { CLUSTER_COLORS, svgUrl, toggle, Spinner, Chip, type Runner } from '../ui';

const THUMB = 84;

export function ImageMap({ store, runner, stage, setStage }: { store: Store; runner: Runner; stage: string; setStage: (s: string) => void }) {
  const { state: s, update } = store;
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; startX: number; startY: number; moved: boolean } | null>(null);

  // r45*: distinct prompts that produced images
  const prompts = useMemo(() => [...new Set(s.images.map((im) => im.prompt))], [s.images]);
  // P16 tool_1 select: r21* + r46* -> r47*
  const visible = s.images.filter((im) => s.layout[im.id] && (!s.promptFilter.length || s.promptFilter.includes(im.prompt)));
  const unplaced = s.images.filter((im) => !s.layout[im.id]);
  const clusterIds = [...new Set(Object.values(s.clusters))].sort((a, b) => a - b);
  const counts = (c: number) => s.images.filter((im) => s.clusters[im.id] === c).length;

  const onPointerDown = (e: React.PointerEvent, id: string) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { id, startX: e.clientX, startY: e.clientY, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current; const el = box.current;
    if (!d || !el) return;
    if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 4) d.moved = true;
    if (!d.moved) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width));
    const y = Math.min(0.98, Math.max(0.02, (e.clientY - r.top) / r.height));
    update((cur) => ({ layout: { ...cur.layout, [d.id]: { x, y } } })); // P11 human modify -> r30_2
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current; drag.current = null;
    if (!d || d.moved) return;
    if (e.shiftKey || e.metaKey || e.ctrlKey) update((cur) => ({ marked: toggle(cur.marked, d.id) })); // P17 select r48
    else update(() => ({ selectedImageId: d.id, suggestionPicks: [] }));                              // P8 select r22
  };

  return (
    <div className="map-wrap">
      <div className="map-toolbar">
        <strong>Image map</strong>
        <span className="muted small">{s.images.length} images · click to inspect · drag to move · shift-click to mark</span>
        <span className="grow" />
        {stage && <Spinner label={` ${stage}`} />}
        <label className="small">Spacing <input type="range" min={0.3} max={2.5} step={0.1} value={s.spacing}
          onChange={(e) => applySpacing(store, Number(e.target.value))} /></label>
        <button className="small-btn" disabled={!s.images.length || !!stage} title="Re-project from embeddings (undoes manual moves)"
          onClick={() => runner.run('analysis', () => runMapAnalysis(store, setStage))}>Re-layout</button>
        {s.marked.length > 0 && (
          <>
            <button className="small-btn danger" onClick={() => removeMarked(store)}>Remove {s.marked.length} marked</button>
            <button className="small-btn" onClick={() => update(() => ({ marked: [] }))}>Unmark</button>
          </>
        )}
      </div>

      <div className="map" ref={box} onPointerMove={onPointerMove}>
        {!s.images.length && <div className="empty">Generated images appear here, arranged by visual similarity.</div>}
        {visible.map((im) => {
          const p = s.layout[im.id];
          const c = s.clusters[im.id];
          const color = c !== undefined ? CLUSTER_COLORS[c % CLUSTER_COLORS.length] : '#999';
          const dim = s.selectedCluster !== null && c !== s.selectedCluster;
          return (
            <img key={im.id} src={svgUrl(im.svg)} alt={s.captions[im.id] ?? 'generated image'} title={s.captions[im.id] ?? im.prompt}
              draggable={false}
              className={`thumb${im.id === s.selectedImageId ? ' selected' : ''}${s.marked.includes(im.id) ? ' marked' : ''}${dim ? ' dim' : ''}`}
              style={{ left: `calc(${p.x * 100}% - ${THUMB / 2}px)`, top: `calc(${p.y * 100}% - ${THUMB / 2}px)`, width: THUMB, height: THUMB, borderColor: color }}
              onPointerDown={(e) => onPointerDown(e, im.id)} onPointerUp={onPointerUp} />
          );
        })}
        {unplaced.length > 0 && (
          <div className="unplaced">
            {unplaced.map((im) => <img key={im.id} src={svgUrl(im.svg)} alt="new image" onClick={() => update(() => ({ selectedImageId: im.id }))} />)}
            <span className="small muted">placing…</span>
          </div>
        )}
      </div>

      <div className="map-footer">
        {clusterIds.length > 0 && (
          <div className="legend" aria-label="cluster legend">
            {clusterIds.map((c) => (
              <Chip key={c} color={CLUSTER_COLORS[c % CLUSTER_COLORS.length]} active={s.selectedCluster === c}
                onClick={() => update((cur) => ({ selectedCluster: cur.selectedCluster === c ? null : c, clusterPicks: [] }))}>
                <span className="dot" style={{ background: CLUSTER_COLORS[c % CLUSTER_COLORS.length] }} /> Cluster {c + 1} ({counts(c)})
              </Chip>
            ))}
          </div>
        )}
        {prompts.length > 1 && (
          <div className="filter">
            <span className="small muted">Show images from prompt:</span>
            {prompts.map((p, i) => (
              <Chip key={p} active={s.promptFilter.includes(p)} title={p}
                onClick={() => update((cur) => ({ promptFilter: toggle(cur.promptFilter, p) }))}>
                P{i + 1}: {p.length > 40 ? p.slice(0, 40) + '…' : p}
              </Chip>
            ))}
            {s.promptFilter.length > 0 && <button className="link" onClick={() => update(() => ({ promptFilter: [] }))}>show all</button>}
          </div>
        )}
      </div>
    </div>
  );
}
