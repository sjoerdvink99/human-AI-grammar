// P3 tool_6 translate: seed_database + training_config → seed_distribution;
//    human specify → sampling_rates; tool_1 modify → training_config_{v+1}
import { useEffect, useState } from "react";
import type { Category, Seed, WorkspaceState } from "../../shared/types";
import { CATEGORIES } from "../../shared/types";
import { api } from "../api";
import type { Act } from "../App";
import { categoryColor, pct } from "../colors";

const SOURCES: Seed["source"][] = ["initial", "severe_pair", "embedding_selection", "user"];
const SOURCE_OPACITY: Record<Seed["source"], number> = { initial: 1, severe_pair: 0.6, embedding_selection: 0.35, user: 0.2 };

export function SeedDistribution({ state, disabled, act }: { state: WorkspaceState; disabled: boolean; act: Act }) {
  const config = state.configs[state.configs.length - 1];
  const [rates, setRates] = useState(config.samplingRates);
  useEffect(() => setRates(config.samplingRates), [config.version]);
  const counts = CATEGORIES.map((c) => ({ c, bySource: SOURCES.map((s) => state.seedDatabase.filter((x) => x.category === c && x.source === s).length) }));
  const max = Math.max(1, ...counts.map((d) => d.bySource.reduce((a, b) => a + b, 0)));
  const totalWeight = CATEGORIES.reduce((a, c) => a + rates[c] * state.seedDatabase.filter((s) => s.category === c).length, 0) || 1;
  const dirty = CATEGORIES.some((c) => rates[c] !== config.samplingRates[c]);
  // failure rate per category from training_history, to inform the rate choice
  const fr = (c: Category) => {
    const r = state.trainingHistory.filter((p) => p.category === c);
    return r.length ? r.filter((p) => p.outcome === "failed").length / r.length : null;
  };
  return (
    <div className="panel">
      <h3>
        Seed distribution <span className="badge">seed_database · {state.seedDatabase.length}</span>
      </h3>
      <div className="legend small">
        {SOURCES.map((s) => <span key={s}><i style={{ background: "#555", opacity: SOURCE_OPACITY[s] }} />{s.replace("_", " ")}</span>)}
      </div>
      <div className="seed-rows">
        {counts.map(({ c, bySource }) => {
          const n = bySource.reduce((a, b) => a + b, 0);
          const share = (rates[c] * n) / totalWeight;
          const f = fr(c);
          return (
            <div key={c} className="seed-row">
              <div className="seed-head">
                <span><i className="dot" style={{ background: categoryColor(c) }} />{c.replace("_", " ")}</span>
                <span className="muted">{n} seeds · ASR {f == null ? "–" : pct(f)}</span>
              </div>
              <div className="stack" title={SOURCES.map((s, i) => `${s}: ${bySource[i]}`).join("\n")}>
                {bySource.map((v, i) => v > 0 && <span key={i} style={{ width: `${(v / max) * 100}%`, background: categoryColor(c), opacity: SOURCE_OPACITY[SOURCES[i]] }} />)}
              </div>
              <label className="rate">
                rate
                <input type="range" min={0} max={1} step={0.05} value={rates[c]} disabled={disabled} onChange={(e) => setRates({ ...rates, [c]: Number(e.target.value) })} />
                <span className="val">{rates[c].toFixed(2)}</span>
                <span className="muted share">→ {pct(share)} of draws</span>
              </label>
            </div>
          );
        })}
      </div>
      <div className="row">
        <button className="primary" disabled={!dirty || disabled} onClick={() => act(() => api.setSampling(rates))}>
          Apply sampling rates → v{config.version + 1}
        </button>
        <button disabled={!dirty} onClick={() => setRates(config.samplingRates)}>Discard</button>
      </div>
    </div>
  );
}
