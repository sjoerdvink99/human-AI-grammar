import { useCallback, useEffect, useMemo, useState } from "react";
import { STYLE_AXES, type Dataset, type GroupRun, type RatioSettings, type ReferenceRatio, type TuningRound } from "../../shared/types.ts";
import { api, type Process1Status } from "./api.ts";
import { AttireThumb, RatioBar } from "./common.tsx";
import GroupPanel, { refsKey } from "./GroupPanel.tsx";
import Projections from "./Projections.tsx";
import SocialGraphView from "./SocialGraphView.tsx";
import TunePanel, { DEFAULT_RATIO } from "./TunePanel.tsx";

type Focus = { id: string; mode: "representative" | "uncertain" } | null;

export default function App() {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [p1, setP1] = useState<Process1Status | null>(null);
  const [group, setGroup] = useState<string[]>([]); // player_group_1
  const [reps, setReps] = useState<string[]>([]); // representatives_1
  const [focus, setFocus] = useState<Focus>(null); // selected_player_1 / uncertain_player_1
  const [hover, setHover] = useState<string>();
  const [refs, setRefs] = useState<ReferenceRatio[]>([]); // reference_ratios_1
  const [runs, setRuns] = useState<(GroupRun & { refsKey: string })[]>([]);
  const [groupLoading, setGroupLoading] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);

  useEffect(() => {
    api.dataset().then(setDataset);
    api.process1().then(setP1);
  }, []);
  useEffect(() => {
    if (!p1?.running) return;
    const t = setInterval(() => api.process1().then(setP1), 1500);
    return () => clearInterval(t);
  }, [p1?.running]);

  const result = p1?.result;
  const prefs = useMemo(() => new Map(result?.player_preferences.map((p) => [p.player_id, p]) ?? []), [result]);
  const attireById = useMemo(() => new Map(dataset?.attire_images.map((a) => [a.id, a]) ?? []), [dataset]);
  const latestRun = runs[runs.length - 1];
  const uncertain = latestRun?.uncertain_players.map((u) => u.player_id) ?? [];

  const onLasso = (ids: string[], additive: boolean) => {
    const next = additive ? [...new Set([...group, ...ids])] : ids;
    setGroup(next);
    setReps((r) => r.filter((x) => next.includes(x)));
    setRuns([]);
  };
  const toggleRep = (id: string) => setReps((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id]));

  // [human assign] tuned ratio → reference_ratios
  const assign = useCallback((round: TuningRound) => {
    setRefs((rs) => [...rs.filter((r) => r.player_id !== round.player_id), { player_id: round.player_id, ratio_settings: round.ratio_settings, sd_metrics: round.sd_metrics }]);
  }, []);

  const propagate = async () => {
    setGroupLoading(true);
    setGroupError(null);
    const usable = refs.filter((r) => group.includes(r.player_id));
    try {
      const run = await api.group(group, usable);
      setRuns((rs) => [...rs, { ...run, refsKey: refsKey(refs) }]);
    } catch (e) {
      setGroupError(e instanceof Error ? e.message : String(e));
    } finally {
      setGroupLoading(false);
    }
  };

  const initialRatioFor = (id: string): RatioSettings => {
    const ref = refs.find((r) => r.player_id === id);
    if (ref) return ref.ratio_settings;
    const prop = latestRun?.propagated_ratios.find((p) => p.player_id === id);
    return prop ? { ...DEFAULT_RATIO, weights: prop.weights } : DEFAULT_RATIO;
  };

  const graphPlayer = hover ?? focus?.id;
  const graph = result?.social_graphs.find((g) => g.player_id === graphPlayer);

  if (!dataset || !p1) return <div className="loading">Loading…</div>;

  return (
    <div className="app">
      <header>
        <h1>System X <small>attire recommendation studio</small></h1>
        <div className="steps">
          {p1.steps.map((s) => (
            <span key={s.step} className={`step ${s.status}`} title={s.detail}>
              {s.step}
            </span>
          ))}
          <button disabled={p1.running} onClick={() => api.runProcess1().then(() => api.process1().then(setP1))}>
            {result ? "Rebuild preferences" : p1.running ? "Building…" : "Build player preferences"}
          </button>
        </div>
      </header>

      <main>
        {/* Column 1 — Process 1 */}
        <div className="col">
          <details className="card">
            <summary>
              Source data: {dataset.game_logs.length} game log rows · {dataset.attire_images.length} attire images
            </summary>
            <div className="gallery">
              {dataset.attire_images.map((a) => (
                <AttireThumb key={a.id} a={a} size={38} />
              ))}
            </div>
            <div className="scroll">
              <table className="tbl">
                <thead>
                  <tr><th>Time</th><th>Player</th><th>Event</th><th>Target</th></tr>
                </thead>
                <tbody>
                  {dataset.game_logs.slice(0, 300).map((l, i) => (
                    <tr key={i}>
                      <td>{new Date(l.ts).toISOString().slice(0, 16).replace("T", " ")}</td>
                      <td>{l.player_id}</td>
                      <td>{l.event}</td>
                      <td>{l.target_id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>

          <div className="card">
            <h2>Player preferences</h2>
            {!result && p1.running && <div className="muted">Extracting graphs and embedding them with the model. This takes a minute or two…</div>}
            {!result && !p1.running && (
              <div className="muted">
                {p1.steps.some((s) => s.status === "error") ? `Failed: ${p1.steps.find((s) => s.status === "error")?.detail}` : 'Press "Build player preferences" to run process 1.'}
              </div>
            )}
            {result && (
              <Projections
                projections={result.preference_projections}
                group={group}
                representatives={reps}
                focus={focus?.id}
                uncertain={uncertain}
                hover={hover}
                onHover={setHover}
                onLasso={onLasso}
                onToggleRep={toggleRep}
              />
            )}
          </div>

          {result && (
            <div className="card">
              <h2>Social graph {graphPlayer && <small>{graphPlayer}</small>}</h2>
              <SocialGraphView graph={graph} highlight={new Set(group)} />
              {graphPlayer && prefs.get(graphPlayer) && (
                <div className="taste">
                  {STYLE_AXES.map((ax, i) => (
                    <div key={ax} className="tbar">
                      <span>{ax}</span>
                      <span className="mtrack"><span className="mfill" style={{ width: `${prefs.get(graphPlayer)!.taste[i] * 100}%` }} /></span>
                    </div>
                  ))}
                  <div className="owned">
                    {prefs.get(graphPlayer)!.owned.map((id) => (
                      <AttireThumb key={id} a={attireById.get(id)} size={24} />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Column 2 — group table and tuning (process 2 and the tuning half of process 3) */}
        <div className="col">
          <div className="card">
            <h2>Player group <small>{group.length} selected · {reps.length} representatives</small></h2>
            {!group.length && <div className="muted">Lasso players in a projection to form a group.</div>}
            {group.length > 0 && (
              <div className="scroll short">
                <table className="tbl">
                  <thead>
                    <tr><th>Rep</th><th>Player</th><th>Activity</th><th>Spend</th><th>Friends</th><th>Top taste</th><th>Ref ratio</th><th></th></tr>
                  </thead>
                  <tbody>
                    {group.map((id) => {
                      const p = prefs.get(id)!;
                      const top = STYLE_AXES.map((a, i) => [a, p.taste[i]] as const).sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]).join(", ");
                      const ref = refs.find((r) => r.player_id === id);
                      return (
                        <tr key={id} className={focus?.id === id ? "active" : reps.includes(id) ? "ref" : ""} onMouseEnter={() => setHover(id)} onMouseLeave={() => setHover(undefined)}>
                          <td><input type="checkbox" checked={reps.includes(id)} onChange={() => toggleRep(id)} /></td>
                          <td>{id}</td>
                          <td>{p.activity.toFixed(2)}</td>
                          <td>{p.spend}</td>
                          <td>{p.friends}</td>
                          <td>{top}</td>
                          <td>{ref ? <RatioBar weights={ref.ratio_settings.weights} width={60} /> : ""}</td>
                          <td>{reps.includes(id) && <button onClick={() => setFocus({ id, mode: "representative" })}>Tune</button>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            {focus && dataset ? (
              <TunePanel
                key={`${focus.mode}-${focus.id}`}
                playerId={focus.id}
                mode={focus.mode}
                attire={dataset.attire_images}
                initialRatio={initialRatioFor(focus.id)}
                isReference={refs.some((r) => r.player_id === focus.id)}
                onAssign={assign}
              />
            ) : (
              <div className="muted">Mark representatives in the group, then press "Tune" on one to tune its recommendation ratio.</div>
            )}
          </div>
        </div>

        {/* Column 3 — Process 3 */}
        <div className="col">
          <div className="card">
            <GroupPanel
              group={group}
              refs={refs}
              runs={runs}
              loading={groupLoading}
              error={groupError}
              focus={focus?.id}
              onRemoveRef={(id) => setRefs((rs) => rs.filter((r) => r.player_id !== id))}
              onPropagate={propagate}
              onSelectUncertain={(id) => setFocus({ id, mode: "uncertain" })}
              onHover={setHover}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
