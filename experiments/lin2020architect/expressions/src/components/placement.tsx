// Shared pieces of P1/P2: planes extraction hook (tool_1 extract), the placement editor
// (human_1 specify -> placement), proxy cards (human_1 select), and the placement controls.
import { useEffect, useState } from 'react';
import type { CameraFeed, Placement, Plane, ProxyAsset } from '../../shared/types.ts';
import { svgDataUrl } from '../assets/svg.ts';
import { extractPlanes, loadPixels, planeAt, planeContains } from '../tools/planes.ts';

/** [tool_1 extract]: runs whenever the camera feed changes. */
export function usePlanes(feed: CameraFeed | null) {
  const [planes, setPlanes] = useState<Plane[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!feed) return;
    let cancelled = false;
    setBusy(true);
    loadPixels(feed.dataUrl)
      .then((px) => !cancelled && setPlanes(extractPlanes(px)))
      .finally(() => !cancelled && setBusy(false));
    return () => {
      cancelled = true;
    };
  }, [feed]);
  return { planes, busy };
}

/** A point inside the plane region near its bbox centre. */
export function planeAnchor(p: Plane): { x: number; y: number } {
  const cx = p.bbox.x + p.bbox.w / 2, cy = p.bbox.y + p.bbox.h / 2;
  if (planeContains(p, cx, cy)) return { x: cx, y: cy };
  let best = { x: cx, y: cy }, bd = Infinity;
  for (const c of p.cells) {
    const gx = c % p.grid.cols, gy = (c - gx) / p.grid.cols;
    const x = (gx + 0.5) / p.grid.cols, y = (gy + 0.5) / p.grid.rows;
    const d = Math.hypot(x - cx, y - cy);
    if (d < bd) { bd = d; best = { x, y }; }
  }
  return best;
}

/**
 * [human_1 specify]: drag the ghost proxy over the frame; the wheel scales it; sliders scale/rotate.
 * If `lockPlane` is given, the ghost must stay inside that plane (P1); otherwise it snaps to whatever
 * plane is under it (P2). Positions off every plane are rejected.
 */
export function usePlacementEditor(planes: Plane[], lockPlane: Plane | null) {
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [dragging, setDragging] = useState(false);

  const begin = (plane: Plane, defaultScale = 0.12) => {
    const a = planeAnchor(plane);
    setPlacement({ planeId: plane.id, x: a.x, y: a.y, scale: defaultScale, rotation: 0 });
  };

  const moveTo = (x: number, y: number) => {
    if (!placement) return;
    if (lockPlane) {
      if (planeContains(lockPlane, x, y)) setPlacement({ ...placement, x, y });
      return;
    }
    const p = planeAt(planes, x, y);
    if (p) setPlacement({ ...placement, x, y, planeId: p.id });
  };

  const handlers = {
    onPointerDown: (pt: { x: number; y: number }) => {
      if (!placement) return;
      setDragging(true);
      moveTo(pt.x, pt.y);
    },
    onPointerMove: (pt: { x: number; y: number }) => dragging && moveTo(pt.x, pt.y),
    onPointerUp: () => setDragging(false),
    onWheel: (dy: number) =>
      placement && setPlacement({ ...placement, scale: clampScale(placement.scale * (dy > 0 ? 0.92 : 1.08)) }),
  };

  return { placement, setPlacement, begin, cancel: () => setPlacement(null), handlers, dragging };
}

const clampScale = (s: number) => Math.min(0.45, Math.max(0.03, s));

export function PlacementControls({
  placement, onChange, onPlace, onCancel, planeLabel,
}: {
  placement: Placement;
  onChange: (p: Placement) => void;
  onPlace: () => void;
  onCancel: () => void;
  planeLabel: string;
}) {
  return (
    <div className="placement-controls">
      <p className="small">
        Drag on the frame to position (on <b>{planeLabel}</b>). Scroll to resize.
      </p>
      <label>
        Size
        <input type="range" min={0.03} max={0.45} step={0.005} value={placement.scale}
          onChange={(e) => onChange({ ...placement, scale: Number(e.target.value) })} />
      </label>
      <label>
        Rotation {Math.round(placement.rotation)}°
        <input type="range" min={-180} max={180} step={1} value={placement.rotation}
          onChange={(e) => onChange({ ...placement, rotation: Number(e.target.value) })} />
      </label>
      <div className="btn-row">
        <button className="primary" onClick={onPlace}>Place proxy</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

const BEHAVIOUR_ICON: Record<string, string> = { collect: '★', hazard: '⚠', goal: '⚑', decor: '◆' };

export function ProxyCard({ asset, selected, onClick, note }: { asset: ProxyAsset; selected?: boolean; onClick?: () => void; note?: string }) {
  return (
    <button className={`proxy-card ${selected ? 'selected' : ''}`} onClick={onClick} title={`${asset.name} — fits ${asset.fits.join(', ')}`}>
      <img src={svgDataUrl(asset.svg)} alt="" />
      <span className="name">{asset.name}</span>
      <span className={`badge b-${asset.behaviour}`}>
        {BEHAVIOUR_ICON[asset.behaviour]} {asset.behaviour}{asset.points ? ` +${asset.points}` : ''}
      </span>
      {note && <span className="small muted">{note}</span>}
    </button>
  );
}

export function SceneToolbar({ count, onUndo, canUndo, onClear }: { count: number; onUndo: () => void; canUndo: boolean; onClear: () => void }) {
  return (
    <div className="btn-row scene-toolbar">
      <span className="muted small">Virtual scene: {count} prox{count === 1 ? 'y' : 'ies'}</span>
      <button onClick={onUndo} disabled={!canUndo}>Undo</button>
      <button onClick={() => confirm('Remove all proxies from the virtual scene?') && onClear()} disabled={!count}>Clear</button>
    </div>
  );
}
