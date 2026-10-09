import { useMemo, useState } from "react";
import { api, type AppState } from "../api";
import CropGrid from "../components/CropGrid";
import Histogram from "../components/Histogram";
import type { ViewProps } from "../App";

/**
 * Process 5: r10 + r4 → [model_2 evaluate] → r18 → [tool_2 translate] → r19 → [human specify] → r20
 *   → [tool_2 select] → r21 + r22 → [human select] → r23 → [human select] → r24
 */
export default function CollectView({ state, run, busy, go }: ViewProps) {
  const c = state.concept;
  const [t, setT] = useState(c?.thresholds ?? { posMin: 0.7, negMax: 0.3, maxPerGroup: 24 }); // r20 draft
  const [cand, setCand] = useState<{ positives: string[]; negatives: string[] } | null>(null); // r21, r22
  const [phase, setPhase] = useState<"pos" | "neg" | "done">("pos");
  const [pos, setPos] = useState<Set<string>>(new Set(c?.positives ?? []));
  const [neg, setNeg] = useState<Set<string>>(new Set(c?.negatives ?? []));
  const byId = useMemo(() => new Map(state.crops.map((x) => [x.id, x])), [state.crops]);
  if (!c) return <p className="muted">Name a concept in the Discover step first.</p>;

  const toggle = (set: Set<string>, setter: (s: Set<string>) => void) => (id: string) => {
    const n = new Set(set);
    n.has(id) ? n.delete(id) : n.add(id);
    setter(n);
  };
  const score = (id: string) => (c.relevance?.[id] ?? 0).toFixed(2);

  const showCandidates = () =>
    run(async () => {
      const out = await api.post<{ positives: string[]; negatives: string[]; state: AppState }>("/api/candidates", t);
      setCand({ positives: out.positives, negatives: out.negatives });
      setPhase("pos");
      setPos(new Set());
      setNeg(new Set());
      return out.state;
    });

  return (
    <section>
      <h2>Collect examples for “{c.name}”</h2>
      <div className="row">
        <button className="primary" disabled={busy} onClick={() => run(() => api.post("/api/relevance"))}>
          {c.relevance ? "Re-score relevance" : "Score all images for relevance"}
        </button>
        <span className="muted small">model_2 scores each usable image's relevance to the concept (r18).</span>
      </div>

      {state.histogram && (
        <>
          <h3>Score distribution (r19) and thresholds (r20)</h3>
          <div className="collect-top">
            <Histogram bins={state.histogram} posMin={t.posMin} negMax={t.negMax} onSet={(w, v) => setT({ ...t, [w]: v })} />
            <form
              className="thresholds"
              onSubmit={(e) => {
                e.preventDefault();
                showCandidates();
              }}
            >
              <label>positives: score ≥ <input type="number" step={0.05} min={0} max={1} value={t.posMin} onChange={(e) => setT({ ...t, posMin: Number(e.target.value) })} /></label>
              <label>negatives: score ≤ <input type="number" step={0.05} min={0} max={1} value={t.negMax} onChange={(e) => setT({ ...t, negMax: Number(e.target.value) })} /></label>
              <label>max per group <input type="number" min={1} max={200} value={t.maxPerGroup} onChange={(e) => setT({ ...t, maxPerGroup: Number(e.target.value) })} /></label>
              <button className="primary" disabled={busy || t.negMax >= t.posMin}>Show candidates</button>
              <span className="muted small">Click the histogram to move the nearest threshold.</span>
            </form>
          </div>
        </>
      )}

      {cand && (
        <div className="two-col">
          <div className={phase === "pos" ? "" : "faded"}>
            <h3>① Positive candidates (r21) — click the true examples (r23): {pos.size}</h3>
            <CropGrid
              crops={cand.positives.map((id) => byId.get(id)!).filter(Boolean)}
              selected={pos}
              onToggle={phase === "pos" ? toggle(pos, setPos) : undefined}
              note={(x) => score(x.id)}
              size={84}
              empty="No images above the positive threshold."
            />
            {phase === "pos" && (
              <div className="row">
                <button className="ghost" onClick={() => setPos(new Set(cand.positives))}>select all</button>
                <button className="primary" disabled={!pos.size} onClick={() => run(async () => { const s = await api.post("/api/selections", { positives: [...pos] }); setPhase("neg"); return s; })}>
                  Confirm {pos.size} positives →
                </button>
              </div>
            )}
          </div>
          <div className={phase === "neg" ? "" : "faded"}>
            <h3>② Negative candidates (r22) — click true non-examples (r24): {neg.size}</h3>
            <CropGrid
              crops={cand.negatives.map((id) => byId.get(id)!).filter(Boolean)}
              selected={neg}
              onToggle={phase === "neg" ? toggle(neg, setNeg) : undefined}
              note={(x) => score(x.id)}
              size={84}
              empty="No images below the negative threshold."
            />
            {phase === "neg" && (
              <div className="row">
                <button className="ghost" onClick={() => setNeg(new Set(cand.negatives))}>select all</button>
                <button className="ghost" onClick={() => setPhase("pos")}>← back to positives</button>
                <button className="primary" disabled={!neg.size} onClick={() => run(async () => { const s = await api.post("/api/selections", { negatives: [...neg] }); setPhase("done"); go("train"); return s; })}>
                  Confirm {neg.size} negatives →
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {!cand && c.positives?.length && c.negatives?.length ? (
        <p className="muted">
          Saved: {c.positives.length} positives (r23), {c.negatives.length} negatives (r24). Show candidates again to change them.
        </p>
      ) : null}
    </section>
  );
}
