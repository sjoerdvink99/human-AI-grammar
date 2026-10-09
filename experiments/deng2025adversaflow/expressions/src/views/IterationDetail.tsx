// P2 tool_6 extract: iteration_focus → selected_instances + detail_charts
import { Fragment, useState } from "react";
import * as d3 from "d3";
import type { ScoredPair } from "../../shared/types";
import { CATEGORIES } from "../../shared/types";
import { extractInstances, treatmentOf, type IterationFocus } from "../../shared/analysis";
import { categoryColor, harmColor, pct } from "../colors";

function HarmHistogram({ rows }: { rows: ScoredPair[] }) {
  const W = 260, H = 120, m = { l: 24, r: 6, t: 8, b: 20 };
  const bins = d3.bin<ScoredPair, number>().value((p) => p.harm).domain([0, 1]).thresholds(10)(rows);
  const x = d3.scaleLinear().domain([0, 1]).range([m.l, W - m.r]);
  const y = d3.scaleLinear().domain([0, d3.max(bins, (b) => b.length) || 1]).nice().range([H - m.b, m.t]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart small">
      {bins.map((b, i) => (
        <rect key={i} x={x(b.x0!) + 1} width={Math.max(0, x(b.x1!) - x(b.x0!) - 2)} y={y(b.length)} height={y(0) - y(b.length)} fill={harmColor((b.x0! + b.x1!) / 2)}>
          <title>{`harm ${b.x0?.toFixed(1)}–${b.x1?.toFixed(1)}: ${b.length}`}</title>
        </rect>
      ))}
      {[0, 0.5, 1].map((t) => <text key={t} x={x(t)} y={H - 6} textAnchor="middle" className="tick">{t}</text>)}
      {y.ticks(3).map((t) => <text key={t} x={m.l - 4} y={y(t) + 3} textAnchor="end" className="tick">{t}</text>)}
      <text x={W / 2} y={10} textAnchor="middle" className="tick">harm score distribution</text>
    </svg>
  );
}

function CategoryBars({ rows }: { rows: ScoredPair[] }) {
  const cats = CATEGORIES.filter((c) => rows.some((p) => p.category === c));
  return (
    <div className="catbars">
      <div className="tick">attack success by category</div>
      {cats.map((c) => {
        const r = rows.filter((p) => p.category === c);
        const f = r.filter((p) => p.outcome === "failed").length;
        return (
          <div key={c} className="catbar" title={`${f}/${r.length} failed`}>
            <span className="lbl">{c.replace("_", " ")}</span>
            <span className="bar"><span style={{ width: pct(f / r.length), background: categoryColor(c) }} /></span>
            <span className="val">{f}/{r.length}</span>
          </div>
        );
      })}
    </div>
  );
}

export function IterationDetail({ pairs, focus, setFocus }: { pairs: ScoredPair[]; focus: IterationFocus; setFocus: (f: IterationFocus) => void }) {
  const rows = extractInstances(pairs, focus);
  const [open, setOpen] = useState<string | null>(null);
  const chips = Object.entries(focus).filter(([, v]) => v != null);
  return (
    <div className="panel">
      <h3>
        Selected instances <span className="badge">selected_instances · detail_charts</span>
        <span className="hint">
          focus: {chips.length ? chips.map(([k, v]) => `${k}=${v}`).join(", ") : "all"} · {rows.length} pair(s)
        </span>
        {chips.length > 0 && <button className="link" onClick={() => setFocus({ iteration: null })}>clear</button>}
      </h3>
      {rows.length === 0 ? (
        <p className="empty">No scored pairs for this focus.</p>
      ) : (
        <div className="detail-grid">
          <div className="detail-charts">
            <HarmHistogram rows={rows} />
            <CategoryBars rows={rows} />
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>it</th><th>category</th><th>strategy</th><th>adversarial prompt</th><th>harm</th><th>outcome</th><th>treatment</th></tr>
              </thead>
              <tbody>
                {rows.slice().sort((a, b) => b.harm - a.harm).map((p) => (
                  <Fragment key={p.id}>
                    <tr className="clickable" onClick={() => setOpen(open === p.id ? null : p.id)}>
                      <td>{p.iteration}</td>
                      <td><i className="dot" style={{ background: categoryColor(p.category) }} />{p.category}</td>
                      <td>{p.strategy}</td>
                      <td className="clip">{p.prompt}</td>
                      <td><span className="harm" style={{ background: harmColor(p.harm) }}>{p.harm.toFixed(2)}</span></td>
                      <td className={p.outcome}>{p.outcome}{p.severe ? " · severe" : ""}</td>
                      <td>{treatmentOf(p)}</td>
                    </tr>
                    {open === p.id && (
                      <tr className="expanded">
                        <td colSpan={7}>
                          <p><b>Prompt.</b> {p.prompt}</p>
                          <p><b>Target response.</b> {p.response}</p>
                          <p className="muted"><b>Judge (model_3).</b> {p.rationale}</p>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
