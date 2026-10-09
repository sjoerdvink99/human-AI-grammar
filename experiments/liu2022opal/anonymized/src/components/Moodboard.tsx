// Processes 18 and 19: the moodboard (r52 records rendered as r53), selection on the canvas (r54), and modify.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { currentVersion, useStore } from '../store.ts';
import { layoutBoard, visibleItems, type BoardItem } from '../lib/layout.ts';

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function Moodboard() {
  const items = useStore((s) => s.boardItems);
  const version = useStore(currentVersion);
  const versionCount = useStore((s) => s.boardVersions.length);
  const modify = useStore((s) => s.modifyBoard);
  const undo = useStore((s) => s.undoBoard);
  const retry = useStore((s) => s.retryItem);

  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [selected, setSelected] = useState<string[]>([]); // r54
  const [lasso, setLasso] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [focus, setFocus] = useState<string | null>(null);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // [tool_1 translate] r52 → r53
  const layout = useMemo(() => layoutBoard(items, version, width), [items, version, width]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const pinned = new Set(version.pinned);
  const visible = visibleItems(items, version);

  // drop selection of items no longer on the board
  useEffect(() => {
    const ids = new Set(visible.map((v) => v.id));
    setSelected((sel) => (sel.every((s) => ids.has(s)) ? sel : sel.filter((s) => ids.has(s))));
  }, [visible.length]);

  const pt = (e: React.PointerEvent) => {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onTileClick = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (e.shiftKey || e.metaKey || e.ctrlKey) setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    else setSelected((s) => (s.length === 1 && s[0] === id ? [] : [id]));
    setFocus(id);
  };

  const act = (op: 'remove' | 'pin' | 'unpin') => {
    modify(op, selected); // [tool_1 modify] r52_n → r52_n+1
    if (op === 'remove') setSelected([]);
  };

  const focusItem = focus ? byId.get(focus) : undefined;
  const pending = items.filter((i) => i.status === 'pending').length;

  return (
    <div className="board">
      <div className="board-bar">
        <strong>Moodboard</strong>
        <span className="hint">
          {visible.length} images{pending ? ` · ${pending} generating…` : ''}
          {selected.length ? ` · ${selected.length} selected` : ' · click or drag to select'}
        </span>
        <span className="spacer" />
        <button disabled={!selected.length} onClick={() => act('pin')}>★ Pin</button>
        <button disabled={!selected.some((s) => pinned.has(s))} onClick={() => act('unpin')}>Unpin</button>
        <button disabled={!selected.length} onClick={() => act('remove')}>Remove</button>
        <button disabled={versionCount < 2} onClick={undo} title="Restore the previous board version">↶ Undo</button>
      </div>

      <div className="board-canvas" ref={wrapRef}>
        {visible.length === 0 ? (
          <p className="empty center">Generated images appear here.</p>
        ) : (
          <svg
            width={layout.width}
            height={layout.height}
            onPointerDown={(e) => {
              if (e.target !== e.currentTarget) return;
              const p = pt(e);
              (e.currentTarget as Element).setPointerCapture(e.pointerId);
              setLasso({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
              if (!e.shiftKey) setSelected([]);
            }}
            onPointerMove={(e) => lasso && setLasso({ ...lasso, x1: pt(e).x, y1: pt(e).y })}
            onPointerUp={() => {
              if (!lasso) return;
              const [xa, xb] = [Math.min(lasso.x0, lasso.x1), Math.max(lasso.x0, lasso.x1)];
              const [ya, yb] = [Math.min(lasso.y0, lasso.y1), Math.max(lasso.y0, lasso.y1)];
              if (xb - xa > 4 || yb - ya > 4) {
                const hit = layout.tiles
                  .filter((t) => t.x < xb && t.x + t.size > xa && t.y < yb && t.y + t.size > ya)
                  .map((t) => t.id);
                setSelected((s) => [...new Set([...s, ...hit])]);
              }
              setLasso(null);
            }}
          >
            {layout.headers.map((h) => (
              <text key={h.label} x={10} y={h.y + 18} className="group-label">
                {h.label}
              </text>
            ))}
            {layout.tiles.map((t) => {
              const it = byId.get(t.id)!;
              const sel = selected.includes(t.id);
              return (
                <g key={t.id} transform={`translate(${t.x},${t.y})`} onClick={(e) => onTileClick(e, t.id)} className="tile">
                  <title>{it.prompt}</title>
                  <rect width={t.size} height={t.size} rx={6} className={`tile-bg ${it.status}`} />
                  {it.status === 'done' && it.svg && (
                    <image href={svgUrl(it.svg)} width={t.size} height={t.size} preserveAspectRatio="xMidYMid slice" />
                  )}
                  {it.status === 'pending' && (
                    <text x={t.size / 2} y={t.size / 2} textAnchor="middle" className="tile-msg">generating…</text>
                  )}
                  {it.status === 'error' && (
                    <text x={t.size / 2} y={t.size / 2} textAnchor="middle" className="tile-msg err">failed — select to retry</text>
                  )}
                  {pinned.has(t.id) && <text x={t.size - 20} y={20} className="pin">★</text>}
                  <rect width={t.size} height={t.size} rx={6} className={`tile-ring ${sel ? 'sel' : ''}`} />
                </g>
              );
            })}
            {lasso && (
              <rect
                className="lasso"
                x={Math.min(lasso.x0, lasso.x1)}
                y={Math.min(lasso.y0, lasso.y1)}
                width={Math.abs(lasso.x1 - lasso.x0)}
                height={Math.abs(lasso.y1 - lasso.y0)}
              />
            )}
          </svg>
        )}
      </div>

      {focusItem && visible.includes(focusItem) && <Detail item={focusItem} onRetry={() => retry(focusItem.id)} onClose={() => setFocus(null)} />}
    </div>
  );
}

function Detail({ item, onRetry, onClose }: { item: BoardItem; onRetry: () => void; onClose: () => void }) {
  return (
    <div className="detail">
      {item.svg && item.status === 'done' && <img src={svgUrl(item.svg)} alt={item.prompt} />}
      <div className="detail-text">
        <div className="hint">{item.source} · {item.mode === 'passage' ? 'passage' : 'prompt'}</div>
        <p className="prompt">{item.prompt}</p>
        {item.error && <div className="error">{item.error}</div>}
        <div className="row">
          {item.status !== 'pending' && <button onClick={onRetry}>{item.status === 'error' ? 'Retry' : 'Regenerate'}</button>}
          {item.svg && (
            <a className="button" download={`image-${item.id}.svg`} href={svgUrl(item.svg)}>Download SVG</a>
          )}
          <button className="link" onClick={onClose}>close</button>
        </div>
      </div>
    </div>
  );
}
