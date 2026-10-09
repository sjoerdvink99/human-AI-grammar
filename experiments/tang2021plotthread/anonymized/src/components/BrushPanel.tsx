// Process 3 — Drill down.
// r1 + r11* → [human select] r12 → [human specify] r13 → [tool translate] r14 → [tool execute] r15
//   → [human modify] r16
import { useRef, useState } from "react";
import type { Brush, Dataset, FilterQuery, Visual } from "../types";
import { executeChart } from "../tools/execute";
import { computeLayout } from "../tools/layout";
import { translateBrush } from "../tools/translate";
import { ChartEditor } from "./ChartEditor";
import { ChartView } from "./ChartView";
import { BrushLayer } from "./DrawLayers";

interface Props {
  dataset: Dataset;
  picked: Visual | null; // r12
  gallery: Visual[]; // r11*
  onPick: (v: Visual) => void;
}

const W = 600, H = 360;

export function BrushPanel({ dataset, picked, gallery, onPick }: Props) {
  const [brush, setBrush] = useState<Brush | null>(null); // r13
  const [filter, setFilter] = useState<FilterQuery | null>(null); // r14
  const [versions, setVersions] = useState<Visual[]>([]); // r15 (v1), r16 (later versions)
  const [error, setError] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const exportRef = useRef<HTMLDivElement>(null);

  if (picked && picked.id !== pickedId) {
    setPickedId(picked.id);
    setBrush(null);
    setFilter(null);
    setVersions([]);
    setError(null);
  }

  if (!gallery.length) return <section className="card"><p className="muted">Run a recommendation first; drill-down starts from a chart in the gallery.</p></section>;

  const onBrush = (b: Brush) => {
    if (!picked) return;
    setBrush(b);
    setError(null);
    try {
      const fq = translateBrush(b, picked, computeLayout(picked, W, H)); // [tool translate]
      setFilter(fq);
      const spec = { ...picked.spec, id: picked.spec.id + "-f", title: `${picked.spec.title} (filtered)`, filters: [...(picked.spec.filters ?? []), ...fq.filters] };
      const v = executeChart(spec, dataset, "drill"); // [tool execute]
      if (!v.data.series.some((s) => s.points.length)) throw new Error("No data inside the brushed region.");
      setVersions([v]);
    } catch (e) {
      setError(String((e as Error).message));
    }
  };

  const latest = versions[versions.length - 1];

  const exportSvg = () => {
    const svg = exportRef.current?.querySelector("svg");
    if (!svg) return;
    const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "chart.svg";
    a.click();
  };

  return (
    <div>
      <section className="card">
        <h3>Gallery <span className="tag">r11*</span></h3>
        <div className="strip">
          {gallery.map((g) => (
            <button key={g.id} className={picked?.id === g.id ? "thumb on" : "thumb"} onClick={() => onPick(g)}>
              <ChartView visual={g} width={200} height={140} />
            </button>
          ))}
        </div>
      </section>
      {picked && (
        <div className="grid2">
          <section className="card">
            <h3>Selected chart <span className="tag">r12</span></h3>
            <p className="muted">Drag a rectangle over the region you want to drill into.</p>
            <ChartView visual={picked} width={W} height={H} overlay={(l) => <BrushLayer layout={l} brush={brush} onBrush={onBrush} />} />
            {error && <p className="error">{error}</p>}
            {filter && (
              <details className="record" open>
                <summary>Filter <span className="tag">r14</span></summary>
                <pre>{JSON.stringify(filter.filters.map((f) => ("in" in f ? f : { ...f, min: fmt(dataset, f.field, f.min), max: fmt(dataset, f.field, f.max) })), null, 2)}</pre>
              </details>
            )}
          </section>
          <section className="card">
            <h3>
              Drill-down <span className="tag">{latest && latest.version > 1 ? "r16" : "r15"}</span>
            </h3>
            {!latest && <p className="muted">The filtered chart appears here. You can then rearrange it and export it.</p>}
            {latest && (
              <div ref={exportRef}>
                <ChartEditor visual={latest} label="Drill-down chart" width={W} height={H} onCommit={(v) => setVersions([...versions, v])} />
                <div className="editor-bar">
                  <span className="muted">{versions.length} version(s)</span>
                  <span className="spacer" />
                  <button disabled={versions.length < 2} onClick={() => setVersions(versions.slice(0, -1))}>Undo edit</button>
                  <button onClick={exportSvg}>Export SVG</button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function fmt(ds: Dataset, field: string, v: number) {
  const t = ds.fields.find((f) => f.name === field)?.type;
  return t === "date" ? new Date(v).toISOString().slice(0, 10) : +v.toFixed(2);
}
