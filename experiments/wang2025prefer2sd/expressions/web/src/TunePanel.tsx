// Ratio tuning for one player. Used by process 2 (selected_player_1 = a representative) and by the
// second half of process 3 (uncertain_player_1). Each run is one round; rounds are kept for comparison.
import { useEffect, useState } from "react";
import { POOLS, POOL_LABELS, type Attire, type CandidateRow, type PoolName, type RatioSettings, type TuningRound } from "../../shared/types.ts";
import { api } from "./api.ts";
import { AttireThumb, POOL_COLORS, PoolLegend, RatioBar, SdMetricsView, Spinner } from "./common.tsx";

export const DEFAULT_RATIO: RatioSettings = { weights: { style: 0.4, social: 0.25, popular: 0.2, explore: 0.15 }, pool_size: 12, k: 8 };

interface Props {
  playerId: string;
  mode: "representative" | "uncertain";
  attire: Attire[];
  initialRatio?: RatioSettings;
  isReference: boolean;
  onAssign: (round: TuningRound) => void; // [human assign]
}

export default function TunePanel({ playerId, mode, attire, initialRatio, isReference, onAssign }: Props) {
  const byId = new Map(attire.map((a) => [a.id, a]));
  const [pools, setPools] = useState<Record<PoolName, CandidateRow[]> | null>(null);
  const [ratio, setRatio] = useState<RatioSettings>(initialRatio ?? DEFAULT_RATIO);
  const [rounds, setRounds] = useState<TuningRound[]>([]);
  const [viewIdx, setViewIdx] = useState<number | null>(null);
  const [editing, setEditing] = useState(true);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // reset when the selected player changes
  useEffect(() => {
    setRounds([]);
    setViewIdx(null);
    setEditing(true);
    setRatio(initialRatio ?? DEFAULT_RATIO);
    setError(null);
  }, [playerId]); // eslint-disable-line react-hooks/exhaustive-deps

  // [tool_3 match] selected_player → candidate_pools*
  useEffect(() => {
    let live = true;
    setPools(null);
    api.pools(playerId, ratio.pool_size).then((p) => live && setPools(p), (e) => live && setError(String(e.message)));
    return () => {
      live = false;
    };
  }, [playerId, ratio.pool_size]);

  const run = async () => {
    setLoading("Sampling pools, fusing, and scoring candidates with model_3…");
    setError(null);
    try {
      const r = await api.tune(playerId, ratio, rounds.length + 1);
      setRounds((rs) => [...rs, r]);
      setViewIdx(rounds.length);
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(null);
    }
  };

  const shown = viewIdx !== null ? rounds[viewIdx] : undefined;
  const prev = viewIdx !== null && viewIdx > 0 ? rounds[viewIdx - 1] : undefined;
  const setW = (k: PoolName, v: number) => setRatio((r) => ({ ...r, weights: { ...r.weights, [k]: v } }));
  const wsum = POOLS.reduce((s, k) => s + ratio.weights[k], 0) || 1;

  return (
    <div className="tune">
      <h3>
        {mode === "representative" ? "Selected player" : "Uncertain player"} <span className="pid">{playerId}</span>
        {isReference && <span className="badge">reference</span>}
      </h3>

      <section>
        <h4>Candidate pools <small>(tool_3 match)</small></h4>
        <PoolLegend />
        {!pools ? (
          <Spinner text="Matching pools…" />
        ) : (
          <div className="pools">
            {POOLS.map((k) => {
              const sampled = new Set(shown?.sampled_pools[k].map((r) => r.attire_id));
              return (
                <div key={k} className="pool" style={{ borderTopColor: POOL_COLORS[k] }}>
                  <div className="poolname">{POOL_LABELS[k]} <small>{pools[k].length}</small></div>
                  <div className="poolitems">
                    {pools[k].map((r) => (
                      <span key={r.attire_id} className={shown && !editing ? (sampled.has(r.attire_id) ? "sampled" : "dim") : ""}>
                        <AttireThumb a={byId.get(r.attire_id)} size={30} title={`${r.attire_id} · ${byId.get(r.attire_id)?.name} · pool relevance ${r.base}`} />
                      </span>
                    ))}
                    {!pools[k].length && <span className="muted">empty</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className={editing ? "" : "locked"}>
        <h4>Ratio settings <small>(human specify{rounds.length ? " / modify" : ""})</small></h4>
        {POOLS.map((k) => (
          <label key={k} className="slider">
            <span style={{ color: POOL_COLORS[k] }}>{POOL_LABELS[k]}</span>
            <input type="range" min={0} max={1} step={0.05} value={ratio.weights[k]} disabled={!editing} onChange={(e) => setW(k, +e.target.value)} />
            <span className="num">{Math.round((ratio.weights[k] / wsum) * 100)}%</span>
          </label>
        ))}
        <div className="row">
          <label>
            Top-K <input type="number" min={3} max={15} value={ratio.k} disabled={!editing} onChange={(e) => setRatio({ ...ratio, k: +e.target.value })} />
          </label>
          <label>
            Pool size <input type="number" min={4} max={30} value={ratio.pool_size} disabled={!editing} onChange={(e) => setRatio({ ...ratio, pool_size: +e.target.value })} />
          </label>
          <RatioBar weights={Object.fromEntries(POOLS.map((k) => [k, ratio.weights[k] / wsum])) as Record<PoolName, number>} width={130} />
        </div>
        {editing && (
          <button className="primary" disabled={!!loading || !pools} onClick={run}>
            {rounds.length ? "Rerun with new ratio" : "Generate recommendations"}
          </button>
        )}
      </section>

      {loading && <Spinner text={loading} />}
      {error && (
        <div className="error">
          {error} <button onClick={run}>Retry</button>
        </div>
      )}

      {shown && (
        <section>
          <h4>
            Recommendations — round {shown.round} <small>(model_3 evaluate → top-{shown.ratio_settings.k})</small>
          </h4>
          <div className="recs">
            {shown.recommendations.map((r, i) => (
              <div key={r.attire_id} className="rec" style={{ borderLeftColor: POOL_COLORS[r.pool] }}>
                <span className="rank">{i + 1}</span>
                <AttireThumb a={byId.get(r.attire_id)} size={40} />
                <div>
                  <div className="rname">{byId.get(r.attire_id)?.name} <small>{r.attire_id}</small></div>
                  <div className="reason">{r.reason}</div>
                </div>
                <span className="score">{r.score.toFixed(2)}</span>
              </div>
            ))}
          </div>
          <details>
            <summary>All candidate scores ({shown.candidate_scores.length} fused candidates)</summary>
            <table className="tbl">
              <thead>
                <tr><th>Item</th><th>Pool</th><th>Pool rel.</th><th>Score</th><th>Reason</th></tr>
              </thead>
              <tbody>
                {[...shown.candidate_scores].sort((a, b) => b.score - a.score).map((r) => (
                  <tr key={r.attire_id}>
                    <td>{r.attire_id} {byId.get(r.attire_id)?.name}</td>
                    <td style={{ color: POOL_COLORS[r.pool] }}>{POOL_LABELS[r.pool]}</td>
                    <td>{r.base.toFixed(2)}</td>
                    <td>{r.score.toFixed(2)}</td>
                    <td>{r.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>

          <h4>SD metrics <small>(tool_4 evaluate{prev ? "; tick = previous round" : ""})</small></h4>
          <SdMetricsView m={shown.sd_metrics} prev={prev?.sd_metrics} />

          <div className="actions">
            {!editing && (
              <button
                onClick={() => {
                  setRatio(shown.ratio_settings);
                  setEditing(true);
                }}
              >
                Adjust ratio &amp; rerun
              </button>
            )}
            <button className="primary" onClick={() => onAssign(shown)}>
              Assign this ratio as reference for {playerId}
            </button>
          </div>
        </section>
      )}

      {rounds.length > 1 && (
        <section>
          <h4>Rounds</h4>
          <table className="tbl rounds">
            <thead>
              <tr><th>#</th><th>Ratio</th><th>K</th><th>Sim</th><th>Div</th><th>Nov</th><th>Soc</th></tr>
            </thead>
            <tbody>
              {rounds.map((r, i) => (
                <tr key={i} className={i === viewIdx ? "active" : ""} onClick={() => setViewIdx(i)}>
                  <td>{r.round}</td>
                  <td><RatioBar weights={r.ratio_settings.weights} width={80} /></td>
                  <td>{r.ratio_settings.k}</td>
                  <td>{r.sd_metrics.similarity.toFixed(2)}</td>
                  <td>{r.sd_metrics.diversity.toFixed(2)}</td>
                  <td>{r.sd_metrics.novelty.toFixed(2)}</td>
                  <td>{r.sd_metrics.social_share.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
