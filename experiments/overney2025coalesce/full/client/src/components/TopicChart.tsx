// Process 8, [tool_2 translate]: topic_assignments -> topic_distribution (interactive stacked bar chart).
// One horizontal bar per topic = number of questions covering it, stacked by section.
import { useState } from "react";
import type { Questionnaire, TopicAssignment } from "../../../shared/schemas";

// Reference categorical palette (fixed order, never cycled). Sections beyond 8 fold into "Other".
const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const OTHER = "#9a9a9a";

export type Segment = { topic: string; sectionKey: string; label: string; color: string; cellIds: string[] };

export function buildDistribution(q: Questionnaire, topics: string[], assignments: TopicAssignment[]) {
  const sectionOf = new Map<string, number>();
  q.sections.forEach((s, i) => s.cells.forEach((c) => sectionOf.set(c.id, i)));
  const series = q.sections.slice(0, 8).map((s, i) => ({ key: s.id, label: s.title || `Section ${i + 1}`, color: SERIES[i] }));
  if (q.sections.length > 8) series.push({ key: "other", label: "Other sections", color: OTHER });
  const keyOf = (cellId: string) => {
    const i = sectionOf.get(cellId);
    return i === undefined ? null : i < 8 ? q.sections[i].id : "other";
  };
  const rows = topics.map((topic) => {
    const segs: Segment[] = series.map((s) => ({ topic, sectionKey: s.key, label: s.label, color: s.color, cellIds: [] }));
    for (const a of assignments) {
      if (!a.topics.includes(topic)) continue;
      const k = keyOf(a.cellId);
      segs.find((s) => s.sectionKey === k)?.cellIds.push(a.cellId);
    }
    return { topic, segs, total: segs.reduce((t, s) => t + s.cellIds.length, 0) };
  });
  return { series, rows };
}

export function TopicChart(props: {
  questionnaire: Questionnaire;
  topics: string[];
  assignments: TopicAssignment[];
  selectedTopic: string | null;
  onSelectTopic: (t: string) => void;
  onHighlight: (ids: Set<string>) => void;
}) {
  const { series, rows } = buildDistribution(props.questionnaire, props.topics, props.assignments);
  const [hover, setHover] = useState<{ seg: Segment; x: number; y: number } | null>(null);
  const [asTable, setAsTable] = useState(false);
  const max = Math.max(1, ...rows.map((r) => r.total));
  const LABEL_W = 120;
  const W = 300;
  const BAR_H = 18;
  const ROW_H = 30;
  const plotW = W - LABEL_W - 28;
  const H = rows.length * ROW_H + 22;
  const ticks = Array.from(new Set([0, Math.ceil(max / 2), max]));

  return (
    <div className="viz-root">
      <div className="row space">
        <div className="legend">
          {series.map((s) => (
            <span key={s.key} className="legend-item">
              <span className="swatch" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
        <button className="link small" onClick={() => setAsTable(!asTable)}>{asTable ? "Chart" : "Table"}</button>
      </div>
      {asTable ? (
        <table className="dist-table">
          <thead>
            <tr>
              <th>Topic</th>
              {series.map((s) => <th key={s.key}>{s.label}</th>)}
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.topic} className={props.selectedTopic === r.topic ? "sel" : ""} onClick={() => props.onSelectTopic(r.topic)}>
                <td>{r.topic}</td>
                {r.segs.map((s) => <td key={s.sectionKey}>{s.cellIds.length || ""}</td>)}
                <td><b>{r.total}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="chart-wrap" onMouseLeave={() => { setHover(null); props.onHighlight(new Set()); }}>
          <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Questions per topic, stacked by section">
            {ticks.map((t) => {
              const x = LABEL_W + (t / max) * plotW;
              return (
                <g key={t}>
                  <line x1={x} x2={x} y1={0} y2={H - 18} className="grid" />
                  <text x={x} y={H - 6} className="tick" textAnchor="middle">{t}</text>
                </g>
              );
            })}
            {rows.map((r, i) => {
              const y = i * ROW_H + 6;
              let x = LABEL_W;
              const sel = props.selectedTopic === r.topic;
              const nonEmpty = r.segs.filter((s) => s.cellIds.length);
              return (
                <g key={r.topic} className={"bar-row" + (sel ? " sel" : "")} onClick={() => props.onSelectTopic(r.topic)}>
                  <rect x={0} y={y - 5} width={W} height={ROW_H} className="row-hit" />
                  <text x={LABEL_W - 8} y={y + BAR_H / 2 + 4} textAnchor="end" className={"bar-label" + (sel ? " sel" : "")}>
                    {r.topic.length > 18 ? r.topic.slice(0, 17) + "…" : r.topic}
                    <title>{r.topic}</title>
                  </text>
                  {nonEmpty.map((s, si) => {
                    const w = (s.cellIds.length / max) * plotW;
                    const gap = si < nonEmpty.length - 1 ? 2 : 0; // 2px surface gap between stacked fills
                    const last = si === nonEmpty.length - 1;
                    const el = (
                      <path
                        key={s.sectionKey}
                        d={barPath(x, y, Math.max(1, w - gap), BAR_H, last ? 4 : 0)}
                        fill={s.color}
                        className="seg"
                        onMouseMove={(e) => {
                          const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                          setHover({ seg: s, x: e.clientX - box.left, y: e.clientY - box.top });
                          props.onHighlight(new Set(s.cellIds));
                        }}
                      />
                    );
                    x += w;
                    return el;
                  })}
                  <text x={x + 4} y={y + BAR_H / 2 + 4} className="bar-value">{r.total}</text>
                </g>
              );
            })}
          </svg>
          {hover && (
            <div className="tooltip" style={{ left: hover.x + 12, top: hover.y + 12 }}>
              <b>{hover.seg.topic}</b>
              <div>
                <span className="swatch" style={{ background: hover.seg.color }} /> {hover.seg.label}: {hover.seg.cellIds.length} question
                {hover.seg.cellIds.length === 1 ? "" : "s"}
              </div>
              <div className="muted">Highlighted in the questionnaire</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Rect with rounded right end (data end) only. */
function barPath(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  return `M${x},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h - rr} Q${x + w},${y + h} ${x + w - rr},${y + h} H${x} Z`;
}
