import { useMemo, useRef, useState } from "react";
import { embedCriteria } from "../api";
import { evaluateCriteria, histogram, scoreDomain, selectByRange } from "../shared/tools";
import type { PipelineResult } from "../shared/types";
import type { Highlight } from "./ImageMap";

interface Props {
  result: PipelineResult;
  highlight: Highlight | null;
  setHighlight: (h: Highlight | null) => void;
  onSelectHighlighted: () => void; // process 3
}

const BINS = 20;
const HW = 300;
const HH = 90;

/** Process 2 — criteria search: r25 → r26 → r27 → r28 → r29 → r30 → r31 → r18_2 (loop back to r25). */
export default function CriteriaPanel({ result, highlight, setHighlight, onSelectHighlighted }: Props) {
  const [text, setText] = useState(""); // r25* (one per line)
  const [queries, setQueries] = useState<string[]>([]); // r26*
  const [scores, setScores] = useState<Record<string, number> | null>(null); // r28*
  const [range, setRange] = useState<[number, number] | null>(null); // r30
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const search = async () => {
    setBusy(true);
    setError(null);
    try {
      const criteria = text.split("\n").map((s) => s.trim()).filter(Boolean);
      const { queries, vectors } = await embedCriteria(criteria); // [tool compose] + [model_2 translate]
      setQueries(queries);
      const sc = evaluateCriteria(vectors, result.imageEmbeddings); // [tool evaluate] r27 + r9 → r28
      setScores(sc);
      setRange(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // [tool translate] r28* → r29
  const domain = useMemo(() => scoreDomain(scores ? Object.values(scores) : []), [scores]);
  const bins = useMemo(() => (scores ? histogram(Object.values(scores), BINS, domain[0], domain[1]) : []), [scores, domain]);
  const toPx = (v: number) => ((v - domain[0]) / (domain[1] - domain[0])) * HW;
  const maxCount = Math.max(1, ...bins.map((b) => b.count));

  const xOf = (e: React.MouseEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    return domain[0] + t * (domain[1] - domain[0]);
  };
  const apply = (rg: [number, number]) => {
    if (!scores) return;
    const lo = Math.min(...rg);
    const hi = Math.max(...rg);
    setRange([lo, hi]);
    const ids = selectByRange(scores, [lo, hi]); // [tool select] r30 → r31*
    setHighlight({ ids, source: `criteria ${lo.toFixed(2)}–${hi.toFixed(2)}` }); // [tool modify] → r18_2
  };

  return (
    <div className="panel">
      <h2>Search by criteria</h2>
      <textarea
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"One criterion per line, e.g.\nwarm colours\ncalm night scene"}
      />
      <button className="primary" disabled={busy || !text.trim()} onClick={search}>
        {busy ? "Scoring…" : scores ? "Update criteria" : "Score images"}
      </button>
      {error && <div className="error">{error}</div>}
      {queries.length > 0 && <div className="muted small">Queries: {queries.join(" | ")}</div>}
      {scores && (
        <>
          <div className="muted small">Drag on the histogram to highlight images with scores in that range.</div>
          <svg
            ref={svgRef}
            className="hist"
            viewBox={`0 0 ${HW} ${HH + 14}`}
            onMouseDown={(e) => {
              drag.current = xOf(e);
              apply([drag.current, drag.current + 0.0001]);
            }}
            onMouseMove={(e) => drag.current !== null && apply([drag.current, xOf(e)])}
            onMouseUp={() => (drag.current = null)}
            onMouseLeave={() => (drag.current = null)}
          >
            {range && <rect x={toPx(range[0])} y={0} width={Math.max(1, toPx(range[1]) - toPx(range[0]))} height={HH} className="hrange" />}
            {bins.map((b, i) => {
              const h = (b.count / maxCount) * (HH - 4);
              const inRange = range && b.x1 > range[0] && b.x0 < range[1];
              return (
                <rect key={i} x={(i * HW) / BINS + 1} y={HH - h} width={HW / BINS - 2} height={h} className={inRange ? "hbar on" : "hbar"}>
                  <title>
                    {b.x0.toFixed(2)}–{b.x1.toFixed(2)}: {b.count}
                  </title>
                </rect>
              );
            })}
            <line x1={0} x2={HW} y1={HH} y2={HH} stroke="#999" />
            {[0, 0.25, 0.5, 0.75, 1].map((t) => (
              <text key={t} x={t * HW} y={HH + 12} fontSize={9} textAnchor={t === 0 ? "start" : t === 1 ? "end" : "middle"} fill="#666">
                {(domain[0] + t * (domain[1] - domain[0])).toFixed(2)}
              </text>
            ))}
          </svg>
          <div className="row">
            <button disabled={!highlight || highlight.ids.length === 0} onClick={onSelectHighlighted}>
              Select highlighted
            </button>
          </div>
        </>
      )}
    </div>
  );
}
