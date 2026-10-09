// Process 2: [model generate]~ -> r7* + r8* -> [tool_3 select] -> r5_2
// Process 4: (r5_2) + (r7*) + (r8*) -> [human select] -> (r5_3)
import { useEffect, useState } from "react";
import { GraphView } from "../components/GraphView";
import { selectBest } from "../shared/tools/graphEngine";
import type { GenerateRequest, GenerateResponse } from "../shared/types";
import type { AppState } from "../state";

export function CandidatesPanel({ app }: { app: AppState }) {
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [genIndex, setGenIndex] = useState(app.generations.length - 1);
  useEffect(() => setGenIndex(app.generations.length - 1), [app.generations.length]);

  useEffect(() => {
    if (!busy) return;
    const t0 = Date.now();
    const t = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(t);
  }, [busy]);

  const generate = async () => {
    setBusy(true);
    setError(null);
    setElapsed(0);
    const body: GenerateRequest = {
      flowchart: app.startFlowchart, // r5_1
      code: app.code, // r1_1
      complexity: app.analysis.complexity, // r4_1
      config: app.genConfig, // r6
    };
    try {
      const res = await fetch("/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? res.statusText);
      const out = data as GenerateResponse;
      // [tool_3 select]: the highest-scoring candidate becomes r5_2
      const best = selectBest(out.scores);
      app.addGeneration({ ...out, autoSelected: best, at: Date.now() });
      app.pushVersion({
        tag: "r5_2",
        note: `auto-selected candidate ${best + 1} (score ${out.scores[best].toFixed(2)})`,
        flowchart: out.candidates[best],
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const gen = app.generations[genIndex];
  const canGenerate = app.code.trim().length > 0 && !busy;

  return (
    <div className="candidates">
      <div className="row">
        <button className="primary" disabled={!canGenerate} onClick={generate}>
          {busy ? `Generating… ${elapsed}s` : app.generations.length ? "Regenerate flowcharts" : "Generate flowcharts"}
        </button>
        {app.generations.length > 1 && (
          <select value={genIndex} onChange={(e) => setGenIndex(Number(e.target.value))} title="earlier generation rounds">
            {app.generations.map((g, i) => (
              <option key={g.at} value={i}>
                round {i + 1} · {new Date(g.at).toLocaleTimeString()}
              </option>
            ))}
          </select>
        )}
      </div>
      {busy && <div className="loading-bar" />}
      {error && <div className="error">Generation failed: {error}</div>}
      {gen?.warnings.length ? (
        <details className="warnings">
          <summary>{gen.warnings.length} validation note(s)</summary>
          <ul>{gen.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </details>
      ) : null}
      {!gen && !busy && <p className="muted">The model proposes several candidate flowcharts with scores; the best one is selected automatically and you can switch to any other.</p>}
      {gen && (
        <div className="gallery">
          {gen.candidates.map((c, i) => {
            const current = JSON.stringify(app.flowchart) === JSON.stringify(c);
            return (
              <div key={i} className={`card ${current ? "current" : ""}`}>
                <div className="card-head">
                  <b>#{i + 1}</b> {c.title}
                  {i === gen.autoSelected && <span className="badge">auto-selected</span>}
                </div>
                <div className="score" title="r8 · candidate score">
                  <span className="score-bar">
                    <span style={{ width: `${gen.scores[i] * 100}%` }} />
                  </span>
                  {gen.scores[i].toFixed(2)}
                </div>
                <div className="thumb">
                  <GraphView flowchart={c} direction={app.genConfig.direction} compact />
                </div>
                {gen.rationales[i] && <p className="rationale">{gen.rationales[i]}</p>}
                <div className="muted small">
                  {c.nodes.length} nodes · {c.edges.length} edges
                </div>
                <button
                  disabled={current}
                  onClick={() => app.pushVersion({ tag: "r5_3", note: `you chose candidate ${i + 1}`, flowchart: c })}
                >
                  {current ? "In use" : "Use this flowchart"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
