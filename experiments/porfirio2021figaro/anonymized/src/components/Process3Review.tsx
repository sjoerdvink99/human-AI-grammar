import { useEffect, useState, type ReactElement } from 'react';
import { CATEGORIES, type Category, type SpanSelection } from '../../shared/types';
import type { StepProps } from '../App';
import { api } from '../api';
import { CATEGORY_COLOR } from './PlanView';
import RoomTables from './RoomTables';

function Highlighted({ text, spans }: { text: string; spans: SpanSelection[] }) {
  const marks = spans.filter((s) => s.end > s.start && !(s.start === 0 && s.end === text.length)).sort((a, b) => a.start - b.start);
  const parts: ReactElement[] = [];
  let pos = 0;
  marks.forEach((m, i) => {
    if (m.start < pos) return;
    parts.push(<span key={`t${i}`}>{text.slice(pos, m.start)}</span>);
    parts.push(<mark key={`m${i}`} title={m.reason}>{text.slice(m.start, m.end)}</mark>);
    pos = m.end;
  });
  parts.push(<span key="end">{text.slice(pos)}</span>);
  const whole = spans.some((s) => s.start === 0 && s.end === text.length && text.length > 0);
  return <span className={whole ? 'whole-flag' : ''}>{text ? parts : <i className="muted">no transcript</i>}</span>;
}

/** Process 3: [tool_1 select] -> r11, [human assign] -> r9_2, [tool_1 modify] -> r10_2 */
export default function Process3Review({ project, setProject, goTo }: StepProps) {
  const [choice, setChoice] = useState<Record<string, Category>>(() =>
    Object.fromEntries((project.r9_2 ?? project.r9_1 ?? []).map((l) => [l.zoneId, l.category])),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [onlyFlagged, setOnlyFlagged] = useState(false);

  // tool_1 select runs automatically once the tables exist
  useEffect(() => {
    if (project.r10_1 && !project.r11) api('p3/select', {}).then(setProject).catch((e) => setError(e.message));
  }, [project.r10_1, project.r11]);

  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      const labels = Object.entries(choice).map(([zoneId, category]) => ({ zoneId, category }));
      await api('p3/assign', { labels });
      const p = await api('p3/modify', {});
      setProject(p);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const rows = (project.r10_1 ?? []).flatMap((t) => t.rows);
  const flagsFor = (zoneId: string) => (project.r11 ?? []).filter((s) => s.zoneId === zoneId);
  const shown = onlyFlagged ? rows.filter((r) => flagsFor(r.zoneId).length) : rows;
  const changedCount = (project.r9_1 ?? []).filter((l) => choice[l.zoneId] && choice[l.zoneId] !== l.category).length;

  return (
    <section className="single">
      <div className="panel wide">
        <h2>3 · Review labels</h2>
        <p className="hint">
          The model labelled each clip. Highlighted words hint at a different category (hover for the reason). Confirm or change each label, then apply.
        </p>
        <div className="row">
          <label><input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} /> Only flagged ({new Set((project.r11 ?? []).map((s) => s.zoneId)).size})</label>
          <span className="muted">{project.r11 ? `${project.r11.length} flagged spans (r11)` : 'flagging…'}</span>
        </div>
        <div className="review-list">
          {shown.map((r) => {
            const lab = project.r9_1?.find((l) => l.zoneId === r.zoneId);
            const flags = flagsFor(r.zoneId);
            return (
              <div key={r.zoneId} className={`review ${flags.length ? 'flagged' : ''}`}>
                <div className="li-head">
                  <b>{r.zoneId}</b> <span className="muted">{r.room}</span>
                  {lab && <span className="muted">model: <b style={{ color: CATEGORY_COLOR[lab.category] }}>{lab.category}</b> ({lab.confidence.toFixed(2)}) — {lab.rationale}</span>}
                </div>
                <div className="transcript"><Highlighted text={r.transcript} spans={flags} /></div>
                {flags.length > 0 && <ul className="reasons">{[...new Set(flags.map((f) => f.reason))].map((x) => <li key={x}>{x}</li>)}</ul>}
                <div className="seg">
                  {CATEGORIES.map((c) => (
                    <button key={c} className={choice[r.zoneId] === c ? 'on' : ''} style={choice[r.zoneId] === c ? { background: CATEGORY_COLOR[c], borderColor: CATEGORY_COLOR[c] } : undefined}
                      onClick={() => setChoice({ ...choice, [r.zoneId]: c })}>
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <div className="row sticky">
          <button className="primary" disabled={busy || !project.r11} onClick={apply}>
            Apply labels ({changedCount} changed)
          </button>
          {error && <span className="error">{error}</span>}
          {project.r10_2 && <button className="primary" onClick={() => goTo(4)}>Next: compile tour →</button>}
        </div>
        {project.r10_2 && (
          <>
            <h3>Updated room tables (r10, version 2) — changed cells highlighted</h3>
            <RoomTables tables={project.r10_2} previous={project.r10_1} />
          </>
        )}
      </div>
    </section>
  );
}
