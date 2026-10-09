import * as d3 from "d3";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, CropItem, NewClass, Ranges } from "../api";
import CropGrid from "./CropGrid";

interface Props {
  cls: NewClass;
  version: number;
  onCurated: (simple: number[], hard: number[]) => void;
  onError: (e: unknown) => void;
}

const W = 460;
const H = 130;
const M = { l: 30, r: 10, t: 8, b: 22 };

type Handle = "simple0" | "simple1" | "hard0" | "hard1";

/**
 * Process 5: [model_2 evaluate] similarity_scores_1 → [tool_2 translate] similarity_distribution_1
 * → [human specify] filter_ranges_1 → [tool_2 select] simple/hard candidates
 * → [human select] curated_simple_1 → [human select] curated_hard_1.
 */
export default function FilterPanel({ cls, version, onCurated, onError }: Props) {
  const [scores, setScores] = useState<number[]>([]);
  const [ranges, setRanges] = useState<Ranges | null>(null);
  const [cands, setCands] = useState<{ simple: CropItem[]; hard: CropItem[] }>({ simple: [], hard: [] });
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  const [reserved, setReserved] = useState<Set<number>>(new Set(cls.curated_hard));
  const [drag, setDrag] = useState<Handle | null>(null);
  const initRemoved = useRef(true);
  const svgRef = useRef<SVGSVGElement>(null);
  const locked = cls.trained;

  useEffect(() => {
    initRemoved.current = true;
    setReserved(new Set(cls.curated_hard));
    setRemoved(new Set());
    api
      .similarity(cls.name)
      .then((r) => {
        setScores(r.scores);
        setRanges(r.ranges);
      })
      .catch(onError);
  }, [cls.name, version]);

  // [tool_2 select] whenever the ranges settle
  useEffect(() => {
    if (!ranges || drag) return;
    const t = setTimeout(() => {
      api
        .candidates(cls.name, ranges)
        .then((c) => {
          setCands(c);
          if (initRemoved.current && cls.curated_simple.length) {
            const kept = new Set(cls.curated_simple);
            setRemoved(new Set(c.simple.filter((x) => !kept.has(x.id)).map((x) => x.id)));
          }
          initRemoved.current = false;
        })
        .catch(onError);
    }, 150);
    return () => clearTimeout(t);
  }, [ranges, drag, cls.name]);

  // persist curated_simple_1 / curated_hard_1
  const curatedSimple = cands.simple.filter((c) => !removed.has(c.id)).map((c) => c.id);
  const curatedHard = cands.hard.filter((c) => reserved.has(c.id)).map((c) => c.id);
  const key = curatedSimple.join(",") + "|" + curatedHard.join(",");
  useEffect(() => {
    if (initRemoved.current || locked) return;
    const t = setTimeout(() => {
      api
        .curate(cls.name, curatedSimple, curatedHard)
        .then(() => onCurated(curatedSimple, curatedHard))
        .catch(onError);
    }, 300);
    return () => clearTimeout(t);
  }, [key]);

  const [lo, hi] = useMemo(() => {
    const e = d3.extent(scores) as [number, number];
    return e[0] === undefined ? [0, 1] : [e[0] - 0.005, e[1] + 0.005];
  }, [scores]);
  const x = d3.scaleLinear().domain([lo, hi]).range([M.l, W - M.r]).clamp(true);
  const bins = useMemo(() => d3.bin().domain([lo, hi]).thresholds(40)(scores), [scores, lo, hi]);
  const y = d3
    .scaleLinear()
    .domain([0, d3.max(bins, (b) => b.length) ?? 1])
    .nice()
    .range([H - M.b, M.t]);

  const move = (e: React.PointerEvent) => {
    if (!drag || !ranges) return;
    const r = svgRef.current!.getBoundingClientRect();
    const v = Math.max(lo, Math.min(hi, x.invert(((e.clientX - r.left) / r.width) * W)));
    const [which, idx] = [drag.startsWith("simple") ? "simple" : "hard", +drag.slice(-1)] as const;
    const next = [...ranges[which]] as [number, number];
    next[idx] = +v.toFixed(4);
    if (next[0] > next[1]) return;
    setRanges({ ...ranges, [which]: next });
  };

  const band = (which: "simple" | "hard", cls_: string) =>
    ranges && (
      <g className={cls_}>
        <rect x={x(ranges[which][0])} width={Math.max(0, x(ranges[which][1]) - x(ranges[which][0]))} y={M.t} height={H - M.t - M.b} />
        {[0, 1].map((i) => (
          <line
            key={i}
            className="handle"
            x1={x(ranges[which][i])}
            x2={x(ranges[which][i])}
            y1={M.t}
            y2={H - M.b}
            onPointerDown={(e) => {
              if (locked) return;
              (e.target as Element).setPointerCapture(e.pointerId);
              setDrag(`${which}${i}` as Handle);
            }}
          />
        ))}
      </g>
    );

  return (
    <section>
      <h3>Training images by similarity to “{cls.name}”</h3>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="histogram"
        onPointerMove={move}
        onPointerUp={() => setDrag(null)}
      >
        {band("hard", "band-hard")}
        {band("simple", "band-simple")}
        {bins.map((b, i) => (
          <rect
            key={i}
            className="hist-bar"
            x={x(b.x0!) + 0.5}
            width={Math.max(0, x(b.x1!) - x(b.x0!) - 1)}
            y={y(b.length)}
            height={H - M.b - y(b.length)}
          />
        ))}
        <g transform={`translate(0,${H - M.b})`} ref={(g) => { if (g) d3.select(g).call(d3.axisBottom(x).ticks(6)); }} />
        <g transform={`translate(${M.l},0)`} ref={(g) => { if (g) d3.select(g).call(d3.axisLeft(y).ticks(3)); }} />
      </svg>
      {ranges && (
        <div className="range-inputs small">
          <RangeInput label="Simple" color="simple" value={ranges.simple} disabled={locked} onChange={(v) => setRanges({ ...ranges, simple: v })} />
          <RangeInput label="Hard" color="hard" value={ranges.hard} disabled={locked} onChange={(v) => setRanges({ ...ranges, hard: v })} />
          <span className="muted">drag the band edges or type thresholds (CLIP image–text cosine)</span>
        </div>
      )}

      <div className="cand-head">
        <h4>
          <i className="dot simple" /> Simple candidates — {curatedSimple.length}/{cands.simple.length} kept
        </h4>
        <span className="muted small">click to remove unsuitable images</span>
      </div>
      <CropGrid
        items={cands.simple}
        size={54}
        showScore
        maxHeight={190}
        mark={(c) => (removed.has(c.id) ? "removed" : "none")}
        onClick={
          locked
            ? undefined
            : (c) =>
                setRemoved((s) => {
                  const n = new Set(s);
                  n.has(c.id) ? n.delete(c.id) : n.add(c.id);
                  return n;
                })
        }
        empty="No crops in the Simple range."
      />
      <div className="cand-head">
        <h4>
          <i className="dot hard" /> Hard candidates — {curatedHard.length}/{cands.hard.length} reserved
        </h4>
        <span className="muted small">click to reserve images for training</span>
      </div>
      <CropGrid
        items={cands.hard}
        size={54}
        showScore
        maxHeight={190}
        mark={(c) => (reserved.has(c.id) ? "reserved" : "none")}
        onClick={
          locked
            ? undefined
            : (c) =>
                setReserved((s) => {
                  const n = new Set(s);
                  n.has(c.id) ? n.delete(c.id) : n.add(c.id);
                  return n;
                })
        }
        empty="No crops in the Hard range."
      />
    </section>
  );
}

function RangeInput(props: {
  label: string;
  color: string;
  value: [number, number];
  disabled: boolean;
  onChange: (v: [number, number]) => void;
}) {
  const { label, color, value, disabled, onChange } = props;
  return (
    <span className="range-input">
      <i className={`dot ${color}`} /> {label}
      {[0, 1].map((i) => (
        <input
          key={i}
          type="number"
          step={0.005}
          disabled={disabled}
          value={value[i]}
          onChange={(e) => {
            const v = [...value] as [number, number];
            v[i] = +e.target.value;
            if (v[0] <= v[1]) onChange(v);
          }}
        />
      ))}
    </span>
  );
}
