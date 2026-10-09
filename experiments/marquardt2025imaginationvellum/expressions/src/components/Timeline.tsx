// P11: history_data (tool extract) → timeline (tool translate) → moment (human select) → branch_canvas (tool compose)
import { branchFrom, setState, useStore, type Snapshot } from '../store.ts';
import { pointsToPath } from '../geometry.ts';
import { svgDataUri } from '../svgutil.ts';
import type { Board } from '../types.ts';

export function Timeline() {
  const history = useStore((s) => s.history);
  const branches = useStore((s) => s.branches);
  const currentBranch = useStore((s) => s.currentBranch);
  const moment = useStore((s) => s.moment);
  const selected = history.find((h) => h.id === moment);

  return (
    <footer className="timeline">
      <div className="timeline-rows">
        {branches.map((b) => {
          const items = history.filter((h) => h.branch === b.id);
          if (!items.length) return null;
          const from = b.from ? history.findIndex((h) => h.id === b.from) : -1;
          return (
            <div key={b.id} className={b.id === currentBranch ? 'tl-row current' : 'tl-row'}>
              <span className="tl-label">{b.id === 0 ? 'main' : `branch ${b.id}`}{b.id === currentBranch ? ' ●' : ''}</span>
              <div className="tl-dots">
                {from >= 0 && <span className="tl-from" title="branched from">↳ #{from + 1}</span>}
                {items.map((h) => (
                  <button key={h.id} className={`tl-dot${h.id === moment ? ' on' : ''}${/generate|path|stamp|lens|remix|redraw|regenerate/.test(h.label) ? ' gen' : ''}`}
                    title={`#${history.indexOf(h) + 1} ${h.label} — ${new Date(h.time).toLocaleTimeString()}`}
                    onClick={() => setState({ moment: h.id === moment ? null : h.id })} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {selected && (
        <div className="tl-moment">
          <BoardThumb snap={selected} />
          <div>
            <div><b>#{history.indexOf(selected) + 1}</b> {selected.label}</div>
            <div className="muted small">{new Date(selected.time).toLocaleTimeString()} · {selected.board.sketches.length} sketches · {selected.board.strokes.length} strokes</div>
            <div className="row">
              <button className="primary" onClick={() => branchFrom(selected.id)}>Branch from here</button>
              <button onClick={() => setState({ moment: null })}>Close</button>
            </div>
          </div>
        </div>
      )}
    </footer>
  );
}

function BoardThumb({ snap }: { snap: Snapshot }) {
  const svgs = useStore((s) => s.svgs);
  const b: Board = snap.board;
  const pts = [...b.strokes.flatMap((s) => s.points), ...b.sketches.flatMap((s) => [{ x: s.x, y: s.y }, { x: s.x + s.w, y: s.y + s.h }]), ...b.localTags];
  if (!pts.length) return <div className="thumb empty">empty</div>;
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x = Math.min(...xs) - 20, y = Math.min(...ys) - 20, w = Math.max(...xs) - x + 40, h = Math.max(...ys) - y + 40;
  return (
    <svg className="thumb" viewBox={`${x} ${y} ${w} ${h}`}>
      {b.strokes.map((s) => <path key={s.id} d={pointsToPath(s.points)} fill="none" stroke={s.color} strokeWidth={s.width * 2} />)}
      {b.sketches.map((s) => s.svgId && svgs[s.svgId] && <image key={s.id} href={svgDataUri(svgs[s.svgId])} x={s.x} y={s.y} width={s.w} height={s.h} preserveAspectRatio="none" />)}
      {b.localTags.map((t) => <circle key={t.id} cx={t.x} cy={t.y} r={w / 80} fill="#7c3aed" />)}
    </svg>
  );
}
