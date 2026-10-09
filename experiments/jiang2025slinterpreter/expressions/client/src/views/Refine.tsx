import { useEffect, useMemo, useState } from "react";
import type { AppStateSummary, InterpretivePath, KGNode, MetapathStrategy, Prediction, Round } from "../../../shared/types.ts";
import { api, type MetapathSummary, type MetapathWeight } from "../api.ts";
import { Bar, GraphView, MetapathLabel, PathChips } from "../components/GraphView.tsx";

const ACTIONS: { value: MetapathStrategy["action"]; label: string; help: string }[] = [
  { value: "exclude_metapath", label: "Exclude this metapath", help: "The predictor ignores every path of this type." },
  { value: "downweight_relation", label: "Down-weight a relation", help: "Multiply the weight of all edges of one relation by a factor < 1." },
  { value: "upweight_relation", label: "Up-weight a relation", help: "Multiply the weight of all edges of one relation by a factor > 1." },
  { value: "remove_path_edges", label: "Remove this path's edges", help: "Delete the specific KG edges along the suspect path." },
];

/** Process 3: modifier view → suspect path → metapath summary → strategy → retrain → comparison → decide (loop). */
export function Refine({ state, nodes, refresh }: { state: AppStateSummary; nodes: Map<string, KGNode>; refresh: () => Promise<unknown> }) {
  const version = state.currentVersion!;
  const pendingRound = state.rounds.find((r) => !r.decision) ?? null;
  const [topPaths, setTopPaths] = useState<InterpretivePath[]>([]);
  const [metapaths, setMetapaths] = useState<MetapathWeight[]>([]);
  const [suspectPath, setSuspectPath] = useState<InterpretivePath | null>(null); // suspect_path_1
  const [summary, setSummary] = useState<MetapathSummary | null>(null); // metapath_summary_1
  const [action, setAction] = useState<MetapathStrategy["action"]>("exclude_metapath");
  const [relation, setRelation] = useState("associated_with");
  const [factor, setFactor] = useState(0.3);
  const [note, setNote] = useState(""); // operation_note_1
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api.topPaths(version).then(setTopPaths);
    api.metapaths(version).then(setMetapaths);
    setSuspectPath(null);
    setSummary(null);
  }, [version]);

  useEffect(() => {
    if (!suspectPath) return;
    api.metapathSummary(version, suspectPath.metapath).then(setSummary);
    setRelation(suspectPath.relations.find((r) => r !== "SL") ?? suspectPath.relations[0]);
  }, [suspectPath, version]);

  useEffect(() => {
    if (action === "downweight_relation" && factor >= 1) setFactor(0.3);
    if (action === "upweight_relation" && factor <= 1) setFactor(2);
  }, [action, factor]);

  const current = state.versions.find((v) => v.version === version)!;
  const maxW = Math.max(0.001, ...metapaths.map((m) => Math.abs(m.weight)));

  async function submit() {
    if (!suspectPath) return;
    const strategy: MetapathStrategy = { metapath: suspectPath.metapath, action };
    if (action === "downweight_relation" || action === "upweight_relation") Object.assign(strategy, { relation, factor });
    if (action === "remove_path_edges") strategy.pathId = suspectPath.id;
    setBusy(true);
    setErr(null);
    try {
      await api.refine(strategy, note);
      await refresh();
      setNote("");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (pendingRound) return <Comparison round={pendingRound} state={state} refresh={refresh} />;

  return (
    <div className="refine">
      <section className="card col">
        <h3>Model v{version} <span className="muted small">KG v{current.kgVersion}</span></h3>
        <table className="compact"><tbody>{current.performance.map((p) => <tr key={p.metric}><td>{p.metric}</td><td className="num">{p.value.toFixed(3)}</td></tr>)}</tbody></table>
        <h4>Learned metapath weights</h4>
        <div className="scroll short">
          <table className="compact">
            <tbody>
              {metapaths.map((m) => (
                <tr key={m.metapath} className={`${m.excluded ? "dim" : ""} ${suspectPath?.metapath === m.metapath ? "sel" : ""}`}>
                  <td className="small"><MetapathLabel metapath={m.metapath} />{m.excluded && <span className="tag">excluded</span>}</td>
                  <td><Bar value={m.weight} max={maxW} width={70} /></td>
                  <td className="num">{m.weight.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <RoundHistory rounds={state.rounds} />
      </section>

      <section className="card col">
        <h3>Paths behind the top-25 novel predictions</h3>
        <p className="muted small">Click a path that looks spurious to inspect its metapath.</p>
        <div className="scroll">
          <table className="clickable compact">
            <tbody>
              {topPaths.map((p) => (
                <tr key={p.id} className={suspectPath?.id === p.id ? "sel" : ""} onClick={() => setSuspectPath(p)}>
                  <td className="num">{p.importance.toFixed(3)}</td>
                  <td><PathChips path={p} nodes={nodes} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card col">
        <h3>Metapath summary</h3>
        {!suspectPath && <div className="empty">Select a suspect path.</div>}
        {suspectPath && summary && (
          <>
            <div><MetapathLabel metapath={summary.metapath} /></div>
            <GraphView paths={[suspectPath]} nodes={nodes} endpoints={suspectPath.pair} width={380} height={170} />
            <ul className="facts">
              <li>weight <b>{summary.weight.toFixed(3)}</b> (rank {summary.weightRank} of {summary.metapathCount})</li>
              <li><b>{summary.pathCount}</b> interpretive paths use it; it supports <b>{summary.pairsInTop50}</b> of the top-50 novel pairs</li>
              <li>mean path importance {summary.meanImportance.toFixed(3)}</li>
            </ul>
            <h4>Most frequent intermediate nodes</h4>
            <div className="chips">{summary.topIntermediates.map((n) => <span key={n.node} className="chip">{nodes.get(n.node)?.label ?? n.node} ×{n.count}</span>)}</div>
            <h4>Highest-scoring pairs it explains</h4>
            <div className="chips">{summary.topPairs.map((p) => <span key={p.geneA + p.geneB} className={`chip ${p.known ? "known" : p.heldOut ? "held" : ""}`}>{p.geneA}–{p.geneB} {p.score.toFixed(2)}</span>)}</div>

            <h4>Strategy</h4>
            <div className="strategy">
              {ACTIONS.map((a) => (
                <label key={a.value} title={a.help}>
                  <input type="radio" name="action" checked={action === a.value} onChange={() => setAction(a.value)} /> {a.label}
                </label>
              ))}
              {(action === "downweight_relation" || action === "upweight_relation") && (
                <div className="row">
                  <select value={relation} onChange={(e) => setRelation(e.target.value)}>
                    {[...new Set(suspectPath.relations)].map((r) => <option key={r}>{r}</option>)}
                  </select>
                  × <input type="number" step={0.1} min={action === "downweight_relation" ? 0.05 : 1.1} max={action === "downweight_relation" ? 0.95 : 10} value={factor} onChange={(e) => setFactor(Number(e.target.value))} />
                </div>
              )}
              <p className="muted small">{ACTIONS.find((a) => a.value === action)?.help}</p>
              <textarea placeholder="Why is this path suspect? (operation note, required)" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
              <button disabled={busy || !note.trim()} onClick={submit}>{busy ? "Modifying KG and retraining…" : "Apply strategy & retrain"}</button>
              {err && <div className="error">{err}</div>}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function RoundHistory({ rounds }: { rounds: Round[] }) {
  if (!rounds.length) return null;
  return (
    <>
      <h4>Refinement rounds</h4>
      <ol className="rounds small">
        {rounds.map((r) => (
          <li key={r.id}>v{r.from} → v{r.to}: {r.strategy.action.replace(/_/g, " ")}{r.strategy.relation ? ` ${r.strategy.relation} ×${r.strategy.factor}` : ""} — <i>{r.operationNote}</i> — <b>{r.decision ?? "pending"}</b></li>
        ))}
      </ol>
    </>
  );
}

/** model_comparison_1 + the closing [human select]. */
function Comparison({ round, state, refresh }: { round: Round; state: AppStateSummary; refresh: () => Promise<unknown> }) {
  const [before, setBefore] = useState<Prediction[]>([]);
  const [after, setAfter] = useState<Prediction[]>([]);
  useEffect(() => {
    api.predictions(round.from).then(setBefore);
    api.predictions(round.to).then(setAfter);
  }, [round]);
  const perfA = state.versions.find((v) => v.version === round.from)!.performance;
  const perfB = state.versions.find((v) => v.version === round.to)!.performance;
  const shifts = useMemo(() => {
    const key = (p: Prediction) => `${p.geneA}|${p.geneB}`;
    const novelRank = (ps: Prediction[]) => new Map(ps.filter((p) => !p.known).map((p, i) => [key(p), i + 1]));
    const rb = novelRank(before);
    const ra = novelRank(after);
    const top = after.filter((p) => !p.known).slice(0, 20).map((p) => ({ p, now: ra.get(key(p))!, was: rb.get(key(p)) ?? null }));
    const topBefore = new Set(before.filter((p) => !p.known).slice(0, 20).map(key));
    const dropped = before.filter((p) => !p.known).slice(0, 20).filter((p) => (ra.get(key(p)) ?? 999) > 20).map((p) => ({ p, now: ra.get(key(p)) ?? null }));
    return { top, dropped, entered: top.filter((x) => !topBefore.has(key(x.p))).length };
  }, [before, after]);
  const decide = async (d: "adopted" | "reverted") => {
    await api.decide(round.id, d);
    await refresh();
  };
  return (
    <div className="comparison">
      <section className="card col">
        <h3>Model comparison · v{round.from} → v{round.to}</h3>
        <p className="small">Strategy: <b>{round.strategy.action.replace(/_/g, " ")}</b> {round.strategy.relation && <>({round.strategy.relation} ×{round.strategy.factor})</>} on <MetapathLabel metapath={round.strategy.metapath} /></p>
        <p className="small">Note: <i>{round.operationNote}</i></p>
        <table className="compact">
          <thead><tr><th>metric</th><th>v{round.from}</th><th>v{round.to}</th><th>Δ</th></tr></thead>
          <tbody>
            {perfA.map((a, i) => {
              const d = perfB[i].value - a.value;
              return <tr key={a.metric}><td>{a.metric}</td><td className="num">{a.value.toFixed(3)}</td><td className="num">{perfB[i].value.toFixed(3)}</td><td className={`num ${d > 0.0005 ? "up" : d < -0.0005 ? "down" : ""}`}>{d >= 0 ? "+" : ""}{d.toFixed(3)}</td></tr>;
            })}
          </tbody>
        </table>
        <div className="decision">
          <button onClick={() => decide("adopted")}>Adopt modified model (v{round.to})</button>
          <button className="secondary" onClick={() => decide("reverted")}>Keep previous model (v{round.from})</button>
        </div>
        <p className="muted small">Either choice returns to the modifier view for another round. All versions are kept.</p>
      </section>
      <section className="card col">
        <h3>Top-20 novel predictions after modification <span className="muted small">{shifts.entered} new entries</span></h3>
        <table className="compact">
          <thead><tr><th>#</th><th>pair</th><th>score</th><th>was</th></tr></thead>
          <tbody>
            {shifts.top.map(({ p, now, was }) => (
              <tr key={p.geneA + p.geneB}>
                <td className="num">{now}</td>
                <td>{p.geneA}–{p.geneB} {p.heldOut && <span className="tag held">held-out SL</span>}</td>
                <td className="num">{p.score.toFixed(2)}</td>
                <td className={`num ${was == null || was > now ? "up" : was < now ? "down" : ""}`}>{was == null ? "new" : was === now ? "=" : `${was}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {shifts.dropped.length > 0 && (
          <>
            <h4>Dropped out of the top 20</h4>
            <div className="chips">{shifts.dropped.map(({ p, now }) => <span key={p.geneA + p.geneB} className="chip">{p.geneA}–{p.geneB} → #{now ?? "–"}</span>)}</div>
          </>
        )}
      </section>
    </div>
  );
}
