// Processes 1 and 2.
//  P1: [tool_1 extract] -> [model_1 assign] -> [tool_2 match] -> [human_1 select] candidate -> [human_1 specify] placement -> [tool_3 modify]
//  P2: [tool_1 extract] -> [human_1 select] piece -> [human_1 specify] placement -> [tool_3 modify]
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Asset, Layout, Placement, Point, Room, Style } from '../types';
import { CATALOG, svgUrl } from '../catalog';
import { boxAt, extractFootprints, hitTest, overlaps } from '../tools/geometry';
import { matchCandidates } from '../tools/match';
import { moveItem, placeAsset, removeItem } from '../tools/modify';
import PlanCanvas from './PlanCanvas';

interface Props { room: Room; commit: (r: { layout: Layout; assets: Asset[] }) => void }

interface StyleLabel { style: Style; reason: string; forLayout: Layout }

export default function Planner({ room, commit }: Props) {
  const { layout, assets } = room;
  // r4: [tool_1 extract] runs on every new r2/r3
  const footprints = useMemo(() => extractFootprints(layout, assets), [layout, assets]);
  const [showFootprints, setShowFootprints] = useState(false);

  // r5: [model_1 assign]
  const [label, setLabel] = useState<StyleLabel | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [assignError, setAssignError] = useState('');
  const stale = !!label && label.forLayout !== layout;

  const assign = useCallback(async () => {
    if (!room.render) return;
    setAssigning(true); setAssignError('');
    try {
      const res = await fetch('/api/assign-style', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          render: room.render, layout, footprints,
          assets: assets.map(({ id, name, category, style, color }) => ({ id, name, category, style, color })),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? res.statusText);
      setLabel({ style: body.style, reason: body.reason, forLayout: layout });
    } catch (e: any) { setAssignError(e.message); }
    finally { setAssigning(false); }
  }, [room.render, layout, assets, footprints]);

  // r6: [tool_2 match]
  const candidates = useMemo(() => (label ? matchCandidates(footprints, layout, label.style, CATALOG) : []), [label, footprints, layout]);

  // r7_1 (candidate) / r7_2 (placed piece)
  const [candidateId, setCandidateId] = useState<string | null>(null);
  const [itemId, setItemId] = useState<string | null>(null);
  const candidate = candidates.find((c) => c.asset.id === candidateId)?.asset ?? null;
  const item = layout.items.find((i) => i.id === itemId) ?? null;
  const itemAsset = item ? assets.find((a) => a.id === item.assetId) ?? null : null;

  // r8: the spatial instruction, shown as a ghost
  const [ghost, setGhost] = useState<Placement | null>(null);
  const [rotation, setRotation] = useState(0);
  const drag = useRef<{ offset: Point; moved: boolean } | null>(null);

  const isValid = (asset: Asset, pl: Placement, ignoreId?: string) => {
    const b = boxAt(asset, pl.x, pl.y, pl.rotation);
    if (b.x < 0 || b.y < 0 || b.x + b.w > layout.room.width || b.y + b.h > layout.room.depth) return false;
    if (asset.category === 'rug') return true;
    return !footprints.some((f) => f.itemId !== ignoreId && f.category !== 'rug' && overlaps(b, f.bbox));
  };

  const onPointer = (kind: 'down' | 'move' | 'up' | 'leave', p: Point) => {
    if (candidate) {
      // P1 specify: hover previews, click places
      if (kind === 'move') setGhost({ x: Math.round(p.x), y: Math.round(p.y), rotation });
      if (kind === 'leave') setGhost(null);
      if (kind === 'up') {
        const placement = { x: Math.round(p.x), y: Math.round(p.y), rotation }; // r8_1
        commit(placeAsset(layout, assets, candidate, placement)); // [tool_3 modify]
        setCandidateId(null); setGhost(null);
      }
      return;
    }
    // P2 select + specify by dragging
    if (kind === 'down') {
      const hit = hitTest(footprints, p);
      setItemId(hit?.itemId ?? null);
      const it = hit && layout.items.find((i) => i.id === hit.itemId);
      drag.current = it ? { offset: { x: p.x - it.x, y: p.y - it.y }, moved: false } : null;
    }
    if (kind === 'move' && drag.current && item) {
      drag.current.moved = true;
      setGhost({ x: Math.round(p.x - drag.current.offset.x), y: Math.round(p.y - drag.current.offset.y), rotation: item.rotation });
    }
    if (kind === 'up') {
      if (drag.current?.moved && item && ghost) commit(moveItem(layout, assets, item.id, ghost)); // [tool_3 modify]
      drag.current = null; setGhost(null);
    }
  };

  const rotateSelected = (delta: number) => {
    if (candidate) { setRotation((r) => (r + delta + 360) % 360); setGhost((g) => g && { ...g, rotation: (g.rotation + delta + 360) % 360 }); }
    else if (item) commit(moveItem(layout, assets, item.id, { x: item.x, y: item.y, rotation: item.rotation + delta }));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'r' || e.key === 'R') rotateSelected(e.shiftKey ? -90 : 90);
      if (e.key === 'Escape') { setCandidateId(null); setItemId(null); setGhost(null); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && item) { commit(removeItem(layout, assets, item.id)); setItemId(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const ghostAsset = candidate ?? itemAsset;
  const ghostView = ghost && ghostAsset ? { asset: ghostAsset, placement: ghost, valid: isValid(ghostAsset, ghost, candidate ? undefined : item?.id) } : null;

  return (
    <div className="planner">
      <section className="canvas-col">
        <div className="toolbar">
          <label><input type="checkbox" checked={showFootprints} onChange={(e) => setShowFootprints(e.target.checked)} /> Show extracted footprints ({footprints.length})</label>
          <span className="hint">{candidate ? `Click on the plan to place ${candidate.name} · R rotates · Esc cancels` : 'Click a piece to select · drag to move · R rotates · Delete removes'}</span>
        </div>
        <PlanCanvas
          layout={layout} assets={assets} footprints={footprints} showFootprints={showFootprints}
          selectedItemId={candidate ? null : itemId} ghost={ghostView} maxWidth={760} maxHeight={600} onPointer={onPointer}
        />
        <p className="dims">{layout.room.width} × {layout.room.depth} cm · {layout.items.length} pieces</p>
      </section>

      <aside>
        <div className="panel">
          <h2>Room style</h2>
          {label ? (
            <div className={`label-chip ${stale ? 'stale' : ''}`}>
              <strong>{label.style}</strong>
              <p>{label.reason}</p>
              {stale && <p className="warn">The room changed since this was assessed.</p>}
            </div>
          ) : <p className="muted">Ask the model to classify the room's style to get matching furniture.</p>}
          <button className="primary" onClick={assign} disabled={assigning || !room.render}>
            {assigning ? 'Assessing…' : label ? 'Re-assess style' : 'Assess style'}
          </button>
          {assigning && <div className="spinner" />}
          {assignError && <p className="error">{assignError}</p>}
        </div>

        {label && (
          <div className="panel">
            <h2>Matching pieces <small>{label.style}</small></h2>
            <div className="gallery">
              {candidates.map(({ asset, fits, missing }) => (
                <button key={asset.id} className={`card ${candidateId === asset.id ? 'on' : ''} ${fits ? '' : 'nofit'}`}
                  onClick={() => { setCandidateId(candidateId === asset.id ? null : asset.id); setItemId(null); setRotation(0); }}>
                  <img src={svgUrl(asset.svg)} alt={asset.name} />
                  <span>{asset.name}</span>
                  <small>{asset.width}×{asset.depth} {missing ? '· new' : ''}{fits ? '' : ' · no free spot'}</small>
                </button>
              ))}
            </div>
          </div>
        )}

        {item && itemAsset && !candidate && (
          <div className="panel">
            <h2>Selected: {itemAsset.name}</h2>
            <div className="fields">
              {(['x', 'y', 'rotation'] as const).map((k) => (
                <label key={k}>{k}
                  <input type="number" step={k === 'rotation' ? 90 : 5} value={item[k]}
                    onChange={(e) => commit(moveItem(layout, assets, item.id, { ...item, [k]: Number(e.target.value) }))} />
                </label>
              ))}
            </div>
            <div className="row">
              <button onClick={() => rotateSelected(-90)}>⟲ 90°</button>
              <button onClick={() => rotateSelected(90)}>⟳ 90°</button>
              <button className="danger" onClick={() => { commit(removeItem(layout, assets, item.id)); setItemId(null); }}>Remove</button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
