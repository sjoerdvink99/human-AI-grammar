// Process 2 — Recommend.
// r1 + r2 + r5_2 → [human specify] r8 → [model select]~ r9_1 → [tool execute] r10 + r11*
//   → [model select]~ r9_2 → [tool execute] → (same state: loop until the gallery is full)
import { useState } from "react";
import { INTENTS, type ChartSpec, type Dataset, type Intent, type Recommendation, type Visual } from "../types";
import { executeChart } from "../tools/execute";
import { describeVisual, selectInitial, selectMore, type ContextChart } from "../model";
import { ChartView } from "./ChartView";

export const GALLERY_TARGET = 6;
export const MAX_ROUNDS = 3;

export interface RecState {
  intent: Intent | null; // r8
  rounds: Recommendation[]; // r9_1, r9_2, … (kept per round)
  focus: Visual | null; // r10
  gallery: { visual: Visual; round: number }[]; // r11*
}

interface Props {
  dataset: Dataset;
  overview: Visual; // r2
  matchChart: Visual | null; // r5_2 (latest version)
  state: RecState;
  setState: (f: (s: RecState) => RecState) => void;
  onPick: (v: Visual) => void;
}

const INTENT_HELP: Record<Intent, string> = {
  trend: "how values change over time",
  compare: "differences between groups",
  distribution: "spread and shape of values",
  correlation: "relationships between measures",
  composition: "parts of a whole",
  outliers: "unusual values or groups",
};

export function RecommendPanel({ dataset, overview, matchChart, state, setState, onPick }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (intent: Intent) => {
    setError(null);
    setState(() => ({ intent, rounds: [], focus: null, gallery: [] }));
    try {
      // [model select] r1 + r2 + r5_2 + r8 → r9_1
      setBusy("Selecting charts for this intent…");
      const ctx: ContextChart[] = [{ role: "overview chart", description: describeVisual(overview) }];
      if (matchChart) ctx.push({ role: "pattern-match chart", description: describeVisual(matchChart) });
      const r9 = await selectInitial(dataset, intent, ctx);
      // [tool execute] r9 → r10 + r11*
      const focus = executeChart(r9.main!, dataset, "focus");
      let gallery = r9.alternatives.map((s) => ({ visual: executeChart(s, dataset, "alt"), round: 1 }));
      setState((s) => ({ ...s, rounds: [r9], focus, gallery }));

      // loop: [model select] r1 + r5_2 + r10 + r11* → r9_2 → [tool execute] (back to the same state)
      let round = 1;
      while (gallery.length < GALLERY_TARGET && round < MAX_ROUNDS) {
        round++;
        setBusy(`Round ${round}: looking for more perspectives…`);
        const loopCtx: ContextChart[] = matchChart ? [{ role: "pattern-match chart", description: describeVisual(matchChart) }] : [];
        const existing: ChartSpec[] = [focus.spec, ...gallery.map((g) => g.visual.spec)];
        const r9n = await selectMore(dataset, intent, loopCtx, existing);
        if (!r9n.alternatives.length) break;
        const added = r9n.alternatives.map((s) => ({ visual: executeChart(s, dataset, "alt"), round }));
        gallery = [...gallery, ...added];
        setState((s) => ({ ...s, rounds: [...s.rounds, r9n], gallery }));
      }
    } catch (e) {
      setError(String((e as Error).message));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <section className="card">
        <h3>What do you want to see? <span className="tag">r8</span></h3>
        <div className="intents">
          {INTENTS.map((i) => (
            <button key={i} disabled={!!busy} className={state.intent === i ? "intent on" : "intent"} onClick={() => run(i)} title={INTENT_HELP[i]}>
              <b>{i}</b>
              <small>{INTENT_HELP[i]}</small>
            </button>
          ))}
        </div>
        {!matchChart && <p className="muted">Tip: a sketch search first gives the recommender your pattern-match chart as context.</p>}
        {busy && <p className="busy"><span className="spinner" /> {busy}</p>}
        {error && (
          <p className="error">
            {error} {state.intent && <button onClick={() => run(state.intent!)}>Retry</button>}
          </p>
        )}
      </section>
      {state.focus && (
        <div className="grid2">
          <section className="card">
            <h3>Recommended chart <span className="tag">r10</span></h3>
            <ChartView visual={state.focus} width={600} height={360} />
            {state.focus.spec.note && <p className="muted">{state.focus.spec.note}</p>}
            {state.rounds.map((r, i) => (
              <details key={i} className="record">
                <summary>Model selection, round {i + 1} <span className="tag">r9_{i + 1}</span></summary>
                {r.rationale && <p>{r.rationale}</p>}
                <pre>{JSON.stringify({ main: r.main && strip(r.main), alternatives: r.alternatives.map(strip) }, null, 2)}</pre>
              </details>
            ))}
          </section>
          <section className="card">
            <h3>Gallery <span className="tag">r11*</span></h3>
            <p className="muted">Pick a chart to drill into it.</p>
            <div className="gallery">
              {state.gallery.map((g) => (
                <button key={g.visual.id} className="thumb" onClick={() => onPick(g.visual)} title={g.visual.spec.note}>
                  <ChartView visual={g.visual} width={280} height={190} />
                  <span className="round">round {g.round}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function strip(s: ChartSpec) {
  const { id: _id, ...rest } = s;
  return rest;
}
