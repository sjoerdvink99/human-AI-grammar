// Process 3: reference_ratios → [model_4 assign] → [tool_3 execute] → [model_5 select] → [tool_4 evaluate]
import { useState } from "react";
import type { GroupRun, ReferenceRatio } from "../../shared/types.ts";
import { Meter, RatioBar, Spinner } from "./common.tsx";

export const refsKey = (refs: ReferenceRatio[]) => JSON.stringify(refs.map((r) => [r.player_id, r.ratio_settings]));

interface Props {
  group: string[];
  refs: ReferenceRatio[];
  runs: (GroupRun & { refsKey: string })[];
  loading: boolean;
  error: string | null;
  focus?: string;
  onRemoveRef: (id: string) => void;
  onPropagate: () => void;
  onSelectUncertain: (id: string) => void; // [human select] → uncertain_player_1
  onHover: (id?: string) => void;
}

export default function GroupPanel({ group, refs, runs, loading, error, focus, onRemoveRef, onPropagate, onSelectUncertain, onHover }: Props) {
  const [viewIdx, setViewIdx] = useState<number | null>(null);
  const idx = viewIdx ?? runs.length - 1;
  const run = runs[idx];
  const prev = runs[idx - 1];
  const refsInGroup = refs.filter((r) => group.includes(r.player_id));
  const stale = runs.length > 0 && refsKey(refs) !== runs[runs.length - 1].refsKey;

  return (
    <div className="grouppanel">
      <h2>Group propagation</h2>
      <h4>Reference ratios <small>(human assign)</small></h4>
      {!refs.length && <div className="muted">Tune a representative and press "Assign this ratio as reference".</div>}
      {refs.length > 0 && (
        <table className="tbl">
          <thead>
            <tr><th>Player</th><th>Ratio</th><th>K</th><th>Sim</th><th>Div</th><th></th></tr>
          </thead>
          <tbody>
            {refs.map((r) => (
              <tr key={r.player_id} onMouseEnter={() => onHover(r.player_id)} onMouseLeave={() => onHover(undefined)} className={group.includes(r.player_id) ? "" : "dim"}>
                <td>{r.player_id}</td>
                <td><RatioBar weights={r.ratio_settings.weights} width={90} /></td>
                <td>{r.ratio_settings.k}</td>
                <td>{r.sd_metrics.similarity.toFixed(2)}</td>
                <td>{r.sd_metrics.diversity.toFixed(2)}</td>
                <td><button className="link" onClick={() => onRemoveRef(r.player_id)}>remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button className="primary" disabled={loading || !refsInGroup.length || group.length < 2} onClick={onPropagate}>
        {runs.length ? "Re-propagate to group" : "Propagate ratios to group"} ({group.length} members)
      </button>
      {stale && !loading && <div className="hint">Reference ratios changed since the last propagation.</div>}
      {loading && <Spinner text="model_4 propagating ratios → running group recommendations → model_5 checking uncertainty…" />}
      {error && <div className="error">{error}</div>}

      {run && (
        <>
          {runs.length > 1 && (
            <div className="runtabs">
              Runs:{" "}
              {runs.map((_, i) => (
                <button key={i} className={i === idx ? "tab active" : "tab"} onClick={() => setViewIdx(i)}>
                  {i + 1}
                </button>
              ))}
            </div>
          )}
          <h4>Group metrics <small>(tool_4 evaluate{prev ? "; tick = previous run" : ""})</small></h4>
          <div className="sdm">
            <Meter label="Similarity" value={run.group_metrics.mean_similarity} compare={prev?.group_metrics.mean_similarity} />
            <Meter label="Diversity" value={run.group_metrics.mean_diversity} compare={prev?.group_metrics.mean_diversity} />
            <Meter label="Novelty" value={run.group_metrics.mean_novelty} compare={prev?.group_metrics.mean_novelty} />
            <Meter label="Confidence" value={run.group_metrics.mean_confidence} compare={prev?.group_metrics.mean_confidence} />
            <Meter label="Coverage" value={run.group_metrics.catalogue_coverage} compare={prev?.group_metrics.catalogue_coverage} />
          </div>
          <div className="muted">
            {run.group_metrics.members} members · {run.group_metrics.references} references · {run.group_metrics.uncertain} uncertain
          </div>

          <h4>Uncertain players <small>(model_5 select)</small></h4>
          {!run.uncertain_players.length && <div className="muted">None flagged.</div>}
          <ul className="uncertain">
            {run.uncertain_players.map((u) => (
              <li key={u.player_id} className={focus === u.player_id ? "active" : ""} onMouseEnter={() => onHover(u.player_id)} onMouseLeave={() => onHover(undefined)}>
                <b>{u.player_id}</b> {u.reason}
                <button onClick={() => onSelectUncertain(u.player_id)}>Tune</button>
              </li>
            ))}
          </ul>

          <h4>Propagated ratios <small>(model_4 assign)</small> &amp; group recommendations <small>(tool_3 execute)</small></h4>
          <table className="tbl">
            <thead>
              <tr><th>Player</th><th>Ratio</th><th>Conf.</th><th>Near</th><th>Sim</th><th>Div</th><th>Rationale</th></tr>
            </thead>
            <tbody>
              {run.group_recommendations.map((g) => {
                const p = run.propagated_ratios.find((x) => x.player_id === g.player_id);
                const unc = run.uncertain_players.some((u) => u.player_id === g.player_id);
                return (
                  <tr key={g.player_id} className={unc ? "unc" : g.is_reference ? "ref" : ""} onMouseEnter={() => onHover(g.player_id)} onMouseLeave={() => onHover(undefined)}>
                    <td>{g.player_id}{g.is_reference ? " ★" : ""}</td>
                    <td><RatioBar weights={g.weights} width={70} /></td>
                    <td>{p ? <span className="conf" style={{ ["--c" as string]: p.confidence }}>{p.confidence.toFixed(2)}</span> : "—"}</td>
                    <td>{p?.nearest_reference ?? "—"}</td>
                    <td>{g.sd_metrics.similarity.toFixed(2)}</td>
                    <td>{g.sd_metrics.diversity.toFixed(2)}</td>
                    <td className="small">{p?.rationale ?? "tuned by analyst"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
