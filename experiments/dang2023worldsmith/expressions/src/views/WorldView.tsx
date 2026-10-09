// Processes 9 and 10: lay tiles out on a grid, blend them into a world image, rearrange and recompose.
import { useState } from 'react';
import type { Update } from '../App.tsx';
import { runModelOp } from '../api.ts';
import { svgDataUrl } from '../shared/svg.ts';
import { currentSvg, layoutToBlendMask, layoutBounds } from '../shared/tools.ts';
import type { LayoutCell, Project } from '../shared/types.ts';

const COLS = 5;
const ROWS = 4;
const BAND = 128;

export function WorldView({ project, update }: { project: Project; update: Update }) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [error, setError] = useState('');
  const [showMask, setShowMask] = useState(true);
  const [viewIdx, setViewIdx] = useState<number | null>(null);
  const { layout, blendPrompt, worlds, tiles } = project;
  const mask = layoutToBlendMask(layout, BAND); // [tool translate] tile_layout + blend_prompt → blend_mask
  const b = layoutBounds(layout);

  // [human compose] / [human modify]: tile_layout_1 → tile_layout_2
  const setLayout = (fn: (l: LayoutCell[]) => LayoutCell[]) => update((p) => ({ ...p, layout: fn(p.layout) }));
  const drop = (col: number, row: number) => (e: React.DragEvent) => {
    e.preventDefault();
    const tileId = e.dataTransfer.getData('text/tile');
    const from = e.dataTransfer.getData('text/cell');
    if (!tileId) return;
    setLayout((l) => {
      let next = l.filter((c) => !(c.col === col && c.row === row));
      if (from) {
        const [fc, fr] = from.split(',').map(Number);
        const displaced = l.find((c) => c.col === col && c.row === row);
        next = next.filter((c) => !(c.col === fc && c.row === fr));
        if (displaced) next.push({ ...displaced, col: fc, row: fr }); // swap
      }
      return [...next, { tileId, col, row }];
    });
  };

  // [model compose]~ → world_image (versions kept so rounds can be compared)
  const compose = async () => {
    if (!layout.length) return;
    setStatus('loading');
    setError('');
    const used = tiles.filter((t) => layout.some((c) => c.tileId === t.id));
    try {
      const svg = await runModelOp('composeWorld', 0, { layout, tiles: used, blendPrompt, mask });
      update((p) => ({ ...p, worlds: [...p.worlds, { svg, layout, blendPrompt, createdAt: Date.now() }] }));
      setViewIdx(null);
      setStatus('idle');
    } catch (e) {
      setError((e as Error).message);
      setStatus('error');
    }
  };

  const shown = worlds.length ? worlds[viewIdx ?? worlds.length - 1] : null;
  const layoutChanged = worlds.length > 0 && JSON.stringify(sortL(worlds[worlds.length - 1].layout)) !== JSON.stringify(sortL(layout));

  return (
    <div className="world">
      <section className="panel">
        <header>
          <h2>Layout</h2>
          <label className="small">
            <input type="checkbox" checked={showMask} onChange={(e) => setShowMask(e.target.checked)} /> show blend mask
          </label>
        </header>
        <p className="hint">Drag tiles from the library onto the grid. Drag placed tiles to move or swap them; double-click to remove.</p>
        <div className="layout-grid" style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)` }}>
          {Array.from({ length: ROWS * COLS }, (_, i) => {
            const col = i % COLS;
            const row = Math.floor(i / COLS);
            const cell = layout.find((c) => c.col === col && c.row === row);
            const t = cell && tiles.find((x) => x.id === cell.tileId);
            return (
              <div key={i} className={`cell ${t ? 'full' : ''}`} onDragOver={(e) => e.preventDefault()} onDrop={drop(col, row)}>
                {t && (
                  <img
                    src={svgDataUrl(currentSvg(t))}
                    alt={t.name}
                    title={`${t.name} (double-click to remove)`}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/tile', t.id);
                      e.dataTransfer.setData('text/cell', `${col},${row}`);
                    }}
                    onDoubleClick={() => setLayout((l) => l.filter((c) => !(c.col === col && c.row === row)))}
                  />
                )}
              </div>
            );
          })}
          {showMask && layout.length > 0 && (
            <svg
              className="mask-overlay"
              viewBox={`0 0 ${mask.width} ${mask.height}`}
              style={{
                left: `${(b.minC / COLS) * 100}%`,
                top: `${(b.minR / ROWS) * 100}%`,
                width: `${(b.cols / COLS) * 100}%`,
                height: `${(b.rows / ROWS) * 100}%`,
              }}
              preserveAspectRatio="none"
            >
              {mask.rects.map((q, i) => (
                <rect key={i} x={q.x} y={q.y} width={q.w} height={q.h} fill="#ffd54f44" stroke="#ffd54f" strokeDasharray="12 8" strokeWidth={4} />
              ))}
            </svg>
          )}
        </div>
        <div className="row grow">
          <input
            value={blendPrompt}
            onChange={(e) => update((p) => ({ ...p, blendPrompt: e.target.value }))}
            placeholder="Blend prompt, e.g. “one continuous valley at sunset, rivers connect across tiles”"
          />
          <button className="primary" disabled={!layout.length || status === 'loading'} onClick={compose}>
            {worlds.length ? 'Recompose world' : 'Compose world'}
          </button>
        </div>
        {layoutChanged && <p className="small">Layout changed since the last world — recompose to update.</p>}
      </section>

      <section className="panel">
        <header>
          <h2>World {shown ? `v${(viewIdx ?? worlds.length - 1) + 1}` : ''}</h2>
        </header>
        {status === 'loading' && (
          <div className="placeholder">
            <div className="spinner" />
            <span>Blending seams between {layout.length} tiles…</span>
          </div>
        )}
        {status === 'error' && (
          <div className="placeholder err">
            <span>{error}</span>
            <button onClick={compose}>Retry</button>
          </div>
        )}
        {shown && <img className="world-img" src={svgDataUrl(shown.svg)} alt="world" />}
        {shown && <p className="small">Blend prompt: “{shown.blendPrompt || '—'}” · {shown.layout.length} tiles</p>}
        {worlds.length > 1 && (
          <div className="versions">
            <span className="small">Earlier worlds:</span>
            {worlds.map((w, i) => (
              <button key={i} className={`thumb-btn ${i === (viewIdx ?? worlds.length - 1) ? 'on' : ''}`} onClick={() => setViewIdx(i)}>
                <img src={svgDataUrl(w.svg)} alt={`world v${i + 1}`} />
                <span>v{i + 1}</span>
              </button>
            ))}
          </div>
        )}
        {shown && (
          <a className="small" download={`world-v${(viewIdx ?? worlds.length - 1) + 1}.svg`} href={svgDataUrl(shown.svg)}>
            Download SVG
          </a>
        )}
      </section>
    </div>
  );
}

const sortL = (l: LayoutCell[]) => [...l].sort((a, b) => a.row - b.row || a.col - b.col);
