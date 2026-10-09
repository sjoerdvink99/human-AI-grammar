// Shows an image window (r1, r13, r15 or r17) with candidate regions overlaid; clicking a box is a [human select].
import type { Region, TilePriority } from '../../shared/types.ts';
import { heatColor } from '../lib/color.ts';

interface Win {
  row: number;
  col: number;
  span: number;
}

interface Props {
  src: string;
  win: Win;
  aspect: number; // width / height of the window in pixels
  candidates: Region[];
  rankOf: (id: string) => number | undefined;
  selectedId?: string | null;
  hoverId?: string | null;
  onPick?: (r: Region) => void;
  onHover?: (id: string | null) => void;
  heat?: TilePriority[] | null;
  extraOutline?: Win | null; // e.g. the selected fine region drawn on the overview
}

const pct = (v: number, span: number) => `${(v / span) * 100}%`;

export function RegionView({ src, win, aspect, candidates, rankOf, selectedId, hoverId, onPick, onHover, heat, extraOutline }: Props) {
  const inside = (r: Win) => r.row >= win.row && r.col >= win.col && r.row + r.span <= win.row + win.span && r.col + r.span <= win.col + win.span;
  return (
    <div className="region-view" style={{ aspectRatio: String(aspect) }}>
      <img src={src} alt="" draggable={false} />
      {heat?.map((p) => {
        const [, r, c] = p.tileId.split('_').map(Number);
        if (!inside({ row: r, col: c, span: 1 })) return null;
        return (
          <div
            key={p.tileId}
            className="heat"
            style={{
              left: pct(c - win.col, win.span),
              top: pct(r - win.row, win.span),
              width: pct(1, win.span),
              height: pct(1, win.span),
              background: heatColor(p.priority, 0.42),
            }}
          />
        );
      })}
      {/* overlapping windows: draw lower-ranked first so the best-ranked region is on top and clickable */}
      {candidates
        .filter(inside)
        .sort((a, b) => (rankOf(b.id) ?? 99) - (rankOf(a.id) ?? 99))
        .map((r) => {
        const rank = rankOf(r.id);
        const cls = ['cand', r.id === selectedId ? 'selected' : '', r.id === hoverId ? 'hover' : ''].join(' ');
        return (
          <button
            key={r.id}
            className={cls}
            title={`${r.id} — score ${r.score.toFixed(2)}`}
            style={{ left: pct(r.col - win.col, win.span), top: pct(r.row - win.row, win.span), width: pct(r.span, win.span), height: pct(r.span, win.span) }}
            onClick={() => onPick?.(r)}
            onMouseEnter={() => onHover?.(r.id)}
            onMouseLeave={() => onHover?.(null)}
          >
            <span className="badge">#{rank ?? '–'} · {r.score.toFixed(2)}</span>
          </button>
        );
      })}
      {extraOutline && inside(extraOutline) && (
        <div
          className="extra-outline"
          style={{
            left: pct(extraOutline.col - win.col, win.span),
            top: pct(extraOutline.row - win.row, win.span),
            width: pct(extraOutline.span, win.span),
            height: pct(extraOutline.span, win.span),
          }}
        />
      )}
    </div>
  );
}
