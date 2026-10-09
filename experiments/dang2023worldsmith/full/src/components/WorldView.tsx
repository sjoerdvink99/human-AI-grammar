// P9 Blend Image Tiles into World and P10 Revise World Composition.
import { useRef, useState } from 'react';
import { useStore } from '../store';
import { blendMask, maskArea, svgDataUrl } from '../tools';
import { WORLD_H, WORLD_W } from '../types';
import { Stage, toLocal } from './Stage';

const DISPLAY = 960;

export function WorldView() {
  const { project, toggleInWorld, setLayoutRect, setWorldBlendPrompt, blendWorld, selectRound, restoreRoundLayout } = useStore();
  const { world } = project;
  const [showMask, setShowMask] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const placed = project.tiles.filter((t) => world.layout[t.id] && t.image);
  const mask = blendMask(Object.fromEntries(placed.map((t) => [t.id, world.layout[t.id]])));
  const pending = world.rounds.some((r) => r.status === 'pending');
  const round = world.rounds.find((r) => r.id === world.selectedRoundId);

  // [human compose] / [human modify]: drag and resize tiles on the global canvas
  const startDrag = (tileId: string, kind: 'move' | 'resize') => (e: React.PointerEvent) => {
    if (!svgRef.current) return;
    e.stopPropagation();
    const start = toLocal(svgRef.current, e);
    const r0 = useStore.getState().project.world.layout[tileId];
    const move = (ev: PointerEvent) => {
      const q = toLocal(svgRef.current!, ev);
      const dx = q.x - start.x, dy = q.y - start.y;
      if (kind === 'move') setLayoutRect(tileId, { ...r0, x: Math.round(r0.x + dx), y: Math.round(r0.y + dy) });
      else setLayoutRect(tileId, { ...r0, w: Math.max(80, Math.round(r0.w + dx)), h: Math.max(80, Math.round(r0.h + dy)) });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="world">
      <div className="world-top">
        <div className="world-tiles">
          <h3>Tiles on the canvas</h3>
          {project.tiles.map((t) => (
            <label key={t.id} className={'check' + (t.image ? '' : ' disabled')}>
              <input type="checkbox" disabled={!t.image} checked={!!world.layout[t.id]} onChange={() => toggleInWorld(t.id)} />
              {t.name} {!t.image && <span className="muted small">(no image yet)</span>}
            </label>
          ))}
        </div>
        <div className="world-prompt">
          <label className="field">
            <span>Overall description connecting the scenes (blend_prompt)</span>
            <textarea rows={3} value={world.blendPrompt} placeholder="e.g. one continent: the village lagoon flows into the forest river; mountains ring the north"
              onChange={(e) => setWorldBlendPrompt(e.target.value)} />
          </label>
          <div className="actions">
            <button className="primary" disabled={!placed.length || !world.blendPrompt.trim() || pending} onClick={() => void blendWorld()}>
              {world.rounds.length ? 'Blend again' : 'Blend world'}
            </button>
            <label className="check"><input type="checkbox" checked={showMask} onChange={(e) => setShowMask(e.target.checked)} /> Show blend mask ({Math.round((maskArea(mask) / (WORLD_W * WORLD_H)) * 100)}% empty)</label>
            {pending && <span className="muted small"><span className="spinner inline" /> blending…</span>}
          </div>
        </div>
      </div>

      <div className="world-canvas">
        <Stage w={WORLD_W} h={WORLD_H} display={DISPLAY} svgRef={svgRef}>
          {placed.map((t) => {
            const r = world.layout[t.id];
            return (
              <g key={t.id}>
                <svg x={r.x} y={r.y} width={r.w} height={r.h} viewBox="0 0 512 512" preserveAspectRatio="xMidYMid slice">
                  <image href={svgDataUrl(t.image!)} width={512} height={512} />
                </svg>
                <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="transparent" stroke="#08f" strokeWidth={2} style={{ cursor: 'move' }} onPointerDown={startDrag(t.id, 'move')} />
                <text x={r.x + 8} y={r.y + 24} fill="#fff" stroke="#000" strokeWidth={3} paintOrder="stroke" fontSize={20} pointerEvents="none">{t.name}</text>
                <rect x={r.x + r.w - 14} y={r.y + r.h - 14} width={24} height={24} fill="#08f" style={{ cursor: 'nwse-resize' }} onPointerDown={startDrag(t.id, 'resize')} />
              </g>
            );
          })}
          {showMask && <g fill="#ff00aa" opacity={0.35} pointerEvents="none">{mask.rects.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} />)}</g>}
        </Stage>
      </div>

      <div className="rounds">
        <h3>World images (every blend round is kept)</h3>
        <div className="round-strip">
          {world.rounds.map((r, i) => (
            <button key={r.id} className={'round' + (r.id === world.selectedRoundId ? ' on' : '')} onClick={() => selectRound(r.id)}>
              {r.status === 'ok' && r.image ? <img src={svgDataUrl(r.image)} alt="" /> : <div className="cand-ph">{r.status === 'pending' ? <div className="spinner" /> : 'failed'}</div>}
              <span>Round {i + 1}</span>
            </button>
          ))}
        </div>
        {round && (
          <div className="round-view">
            {round.status === 'ok' && round.image && <img src={svgDataUrl(round.image)} alt="world" />}
            {round.status === 'error' && <p className="error">{round.error}</p>}
            <div className="actions">
              <span className="muted small">“{round.blendPrompt}”</span>
              <button className="ghost" onClick={() => restoreRoundLayout(round.id)}>Restore this round's layout</button>
              {round.image && (
                <a className="button ghost" download="world.svg" href={svgDataUrl(round.image)}>Download SVG</a>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
