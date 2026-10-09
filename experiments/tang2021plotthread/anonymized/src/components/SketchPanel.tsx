// Process 1 — Sketch search.
// r1 → [tool execute] → r2 → [human specify] r3 → [tool translate] r4 → [tool execute] r5_1
//    → [human select] r6 → [human specify] r7 → [human modify] r5_2
import { useState } from "react";
import type { Dataset, PatternMatch, PatternQuery, PatternSketch, Visual } from "../types";
import { executePatternQuery } from "../tools/execute";
import { computeLayout } from "../tools/layout";
import { translateSketch } from "../tools/translate";
import { ChartEditor } from "./ChartEditor";
import { ChartView } from "./ChartView";
import { SketchLayer } from "./DrawLayers";

interface Props {
  dataset: Dataset;
  overview: Visual; // r2
  matchVersions: Visual[]; // r5 history (r5_1, r5_2, …)
  setMatchVersions: (v: Visual[]) => void;
}

const W = 600, H = 360;

export function SketchPanel({ dataset, overview, matchVersions, setMatchVersions }: Props) {
  const [sketch, setSketch] = useState<PatternSketch | null>(null); // r3
  const [query, setQuery] = useState<PatternQuery | null>(null); // r4
  const [matches, setMatches] = useState<PatternMatch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [viewIdx, setViewIdx] = useState<number | null>(null);
  const latest = matchVersions[matchVersions.length - 1];
  const shown = viewIdx !== null ? matchVersions[viewIdx] : latest;

  const onSketch = (s: PatternSketch) => {
    setSketch(s);
    setError(null);
    try {
      const q = translateSketch(s, overview, computeLayout(overview, W, H)); // [tool translate]
      setQuery(q);
      const { visual, matches } = executePatternQuery(q, dataset); // [tool execute]
      setMatches(matches);
      setMatchVersions([visual]);
      setViewIdx(null);
    } catch (e) {
      setError(String((e as Error).message));
    }
  };

  const canSketch = overview.data.xType !== "nominal";

  return (
    <div className="grid2">
      <section className="card">
        <h3>Overview <span className="tag">r2</span></h3>
        <p className="muted">
          {canSketch ? "Draw the shape you are looking for, left to right, anywhere on the plot." : "This dataset has no time or numeric x axis to sketch on."}
        </p>
        <ChartView
          visual={overview}
          width={W}
          height={H}
          overlay={canSketch ? (l) => <SketchLayer layout={l} sketch={sketch} onSketch={onSketch} /> : undefined}
        />
        {error && <p className="error">{error}</p>}
        {query && (
          <details className="record">
            <summary>Pattern query <span className="tag">r4</span></summary>
            <pre>
              {JSON.stringify(
                {
                  ...query,
                  xMin: overview.data.xType === "temporal" ? new Date(query.xMin).toISOString().slice(0, 10) : query.xMin,
                  xMax: overview.data.xType === "temporal" ? new Date(query.xMax).toISOString().slice(0, 10) : query.xMax,
                  shape: `[${query.shape.length} z-normalised values]`,
                },
                null,
                2,
              )}
            </pre>
          </details>
        )}
      </section>
      <section className="card">
        <h3>Matches <span className="tag">r5</span></h3>
        {!shown && <p className="muted">Sketch a pattern on the overview to find the series that follow it.</p>}
        {shown && (
          <>
            {viewIdx !== null && viewIdx < matchVersions.length - 1 ? (
              <div className="readonly">
                <ChartView visual={shown} width={W} height={H} />
                <div className="editor-bar">
                  <span className="muted">Viewing v{shown.version} (read-only)</span>
                  <span className="spacer" />
                  <button onClick={() => setViewIdx(null)}>Back to latest</button>
                  <button onClick={() => { setMatchVersions(matchVersions.slice(0, viewIdx + 1)); setViewIdx(null); }}>Revert to this version</button>
                </div>
              </div>
            ) : (
              <ChartEditor visual={shown} label="Match chart" width={W} height={H} onCommit={(v) => setMatchVersions([...matchVersions, v])} />
            )}
            {matchVersions.length > 1 && (
              <div className="versions">
                Versions:{" "}
                {matchVersions.map((v, i) => (
                  <button key={v.version} className={shown === v ? "chip on" : "chip"} onClick={() => setViewIdx(i)}>
                    v{v.version}
                  </button>
                ))}
              </div>
            )}
            <table className="matches">
              <thead>
                <tr><th>#</th><th>{query?.group ?? "series"}</th><th>shape distance</th></tr>
              </thead>
              <tbody>
                {matches.slice(0, 8).map((m, i) => (
                  <tr key={m.key} className={i < (query?.topK ?? 3) ? "top" : ""}>
                    <td>{i + 1}</td>
                    <td>{m.key}</td>
                    <td>
                      <span className="bar" style={{ width: `${Math.min(100, m.distance * 60)}px` }} /> {m.distance}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
    </div>
  );
}
