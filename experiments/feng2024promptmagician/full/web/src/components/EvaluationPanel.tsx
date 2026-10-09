import { useEffect, useRef, useState } from "react";
import * as d3 from "d3";
import type { BrowserItem, Run } from "../../../shared/types";
import { ratingHistogram } from "../../../shared/tools/evaluate";
import { api } from "../api";
import type { CriterionState } from "../App";

/** Process 2: evaluation criteria (evaluation_keywords_1), rating distributions with brush (rating_range_1). */
export function EvaluationPanel({ run, items, criteria, setCriteria, filteredCount }: {
  run: Run | null; items: BrowserItem[]; criteria: CriterionState[];
  setCriteria: (f: (c: CriterionState[]) => CriterionState[]) => void; filteredCount: number;
}) {
  const [pos, setPos] = useState("");
  const [neg, setNeg] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = run?.status === "done" && items.length > 0;

  async function add() {
    if (!run || !pos.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const c = await api.evaluate(run.id, pos.trim(), neg.trim() || null);
      setCriteria((cs) => [...cs, { ...c, range: null }]);
      setPos("");
      setNeg("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <h2>Evaluate &amp; filter</h2>
      <p className="hint">Describe a criterion with opposing keywords (the second is optional — “not …” is used otherwise). Brush a histogram to filter the browser.</p>
      <div className="eval-form">
        <input placeholder="e.g. bright" value={pos} onChange={(e) => setPos(e.target.value)} disabled={!ready || busy} onKeyDown={(e) => e.key === "Enter" && add()} />
        <span>vs</span>
        <input placeholder={pos ? `not ${pos}` : "e.g. dark"} value={neg} onChange={(e) => setNeg(e.target.value)} disabled={!ready || busy} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button onClick={add} disabled={!ready || busy || !pos.trim()}>{busy ? "Rating…" : "Add"}</button>
      </div>
      {error && <div className="error">{error}</div>}
      {criteria.map((c) => (
        <div key={c.id} className="criterion">
          <div className="crit-head">
            <span><b>{c.evaluationKeywords[0]}</b> vs <b>{c.evaluationKeywords[1] ?? `not ${c.evaluationKeywords[0]}`}</b></span>
            <button className="link" onClick={() => setCriteria((cs) => cs.filter((x) => x.id !== c.id))}>remove</button>
          </div>
          <RatingHistogram
            ratings={Object.values(c.ratings)}
            generated={items.filter((i) => i.kind === "generated").map((i) => c.ratings[i.id]).filter((r) => r !== undefined)}
            range={c.range}
            onRange={(range) => setCriteria((cs) => cs.map((x) => (x.id === c.id ? { ...x, range } : x)))}
            labels={[c.evaluationKeywords[1] ?? `not ${c.evaluationKeywords[0]}`, c.evaluationKeywords[0]]}
          />
        </div>
      ))}
      {criteria.length > 0 && <div className="muted">{filteredCount} of {items.length} images pass all filters</div>}
    </section>
  );
}

/** rating_distribution_1 ([tool translate]) with a d3 brush ([human select] rating_range_1). */
function RatingHistogram({ ratings, generated, range, onRange, labels }: {
  ratings: number[]; generated: number[]; range: [number, number] | null;
  onRange: (r: [number, number] | null) => void; labels: [string, string];
}) {
  const ref = useRef<SVGGElement>(null);
  const W = 270, H = 70, M = { l: 4, r: 4, t: 4, b: 16 };
  const x = d3.scaleLinear([0, 1], [M.l, W - M.r]);
  const bins = ratingHistogram(ratings, 20);
  const y = d3.scaleLinear([0, d3.max(bins, (b) => b.count) || 1], [H - M.b, M.t]);

  useEffect(() => {
    const b = d3.brushX().extent([[M.l, M.t], [W - M.r, H - M.b]])
      .on("end", (ev) => {
        if (!ev.sourceEvent) return;
        onRange(ev.selection ? [x.invert(ev.selection[0]), x.invert(ev.selection[1])] : null);
      });
    const g = d3.select(ref.current!);
    g.call(b);
    if (range) g.call(b.move, [x(range[0]), x(range[1])]);
    return () => void g.on(".brush", null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <svg width={W} height={H} className="hist">
      {bins.map((b, i) => {
        const inRange = !range || (b.x1 > range[0] && b.x0 < range[1]);
        return <rect key={i} x={x(b.x0) + 0.5} width={x(b.x1) - x(b.x0) - 1} y={y(b.count)} height={H - M.b - y(b.count)} className={inRange ? "in" : "out"} />;
      })}
      {generated.map((r, i) => <path key={i} d={`M${x(r)},${H - M.b + 1}l-4,6h8z`} className="genmark" />)}
      <text x={M.l} y={H - 2} className="axis">{labels[0]}</text>
      <text x={W - M.r} y={H - 2} className="axis" textAnchor="end">{labels[1]}</text>
      <g ref={ref} />
    </svg>
  );
}
