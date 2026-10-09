// Simulation controls (the simulated phone's clock and sensors) and an inspector for the model state.
import { useState } from 'react';
import { appById } from '../../shared/apps.ts';
import { FEATURES } from '../../shared/features.ts';
import type { CheckResult, PublicState } from '../../shared/types.ts';
import { resolveLocation, type LocationMode } from './sensing.ts';

interface Props {
  server: PublicState;
  simNow: number;
  speed: number;
  setSpeed: (n: number) => void;
  locationMode: LocationMode;
  setLocationMode: (m: LocationMode) => void;
  batteryLevel: number;
  setBatteryLevel: (n: number) => void;
  onWifi: boolean;
  setOnWifi: (b: boolean) => void;
  lastCheck: CheckResult | null;
  error: string | null;
  jumpTo: (t: number) => void;
  onReset: () => void;
}

export function SidePanel(p: Props) {
  const s = p.server;
  const [modelIdx, setModelIdx] = useState<number | null>(null);
  const model = s.models[modelIdx ?? s.models.length - 1];
  const prevModel = model ? s.models[model.version - 2] : undefined;
  const next3am = () => {
    const d = new Date(p.simNow);
    d.setHours(3, 1, 0, 0);
    if (d.getTime() <= p.simNow) d.setDate(d.getDate() + 1);
    return d.getTime();
  };
  const maxW = model ? Math.max(0.5, ...FEATURES.map((f) => Math.abs(model.weights[f.name]))) : 1;

  return (
    <div className="panel">
      <section>
        <h2>Simulation</h2>
        <div className="sim-clock">{new Date(p.simNow).toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' })}</div>
        <div className="row">
          <label>Clock speed</label>
          <select value={p.speed} onChange={(e) => p.setSpeed(Number(e.target.value))}>
            {[1, 10, 30, 60, 120].map((n) => <option key={n} value={n}>{n}×</option>)}
          </select>
        </div>
        <div className="row">
          <button className="btn small" onClick={() => p.jumpTo(p.simNow + 3600_000)}>+1 hour</button>
          <button className="btn small" onClick={() => p.jumpTo(next3am())}>Skip to 03:01 (nightly retrain)</button>
        </div>
        <div className="row">
          <label>Location</label>
          <select value={p.locationMode} onChange={(e) => p.setLocationMode(e.target.value as LocationMode)}>
            <option value="auto">auto ({resolveLocation('auto', p.simNow)})</option>
            <option value="home">home</option>
            <option value="work">work</option>
            <option value="other">other</option>
          </select>
          <label><input type="checkbox" checked={p.onWifi} onChange={(e) => p.setOnWifi(e.target.checked)} /> Wi-Fi</label>
        </div>
        <div className="row">
          <label>Battery {Math.round(p.batteryLevel)}%</label>
          <input type="range" min={1} max={100} value={Math.round(p.batteryLevel)} onChange={(e) => p.setBatteryLevel(Number(e.target.value))} />
        </div>
        <div className="row muted small">
          Phase: <b>{s.phase}</b> · model provider: <b>{s.provider}</b> · labels: {s.ownLabelCount}
        </div>
        {p.error && <div className="error small">{p.error}</div>}
        {p.lastCheck && (
          <div className="small muted">
            Last check: {p.lastCheck.kind === 'pass' ? `not overuse (p=${p.lastCheck.prediction.probability})` : p.lastCheck.kind === 'intervention' ? `overuse (p=${p.lastCheck.intervention.prediction.probability})` : p.lastCheck.kind === 'label_prompt' ? 'label prompt shown' : p.lastCheck.reason}
          </div>
        )}
        <button className="link small" onClick={() => { if (confirm('Reset all data?')) p.onReset(); }}>Reset everything</button>
      </section>

      <section>
        <h2>Personal model</h2>
        {s.training.status === 'running' && <div className="busy">Training ({s.training.reason})…</div>}
        {s.training.status === 'error' && <div className="error small">Last training failed: {s.training.error}</div>}
        {!model && <p className="muted">No model yet. Collect labels in the learning phase.</p>}
        {model && (
          <>
            <div className="row">
              <label>Version</label>
              <select value={model.version - 1} onChange={(e) => setModelIdx(Number(e.target.value))}>
                {s.models.map((m, i) => <option key={m.version} value={i}>v{m.version} · {new Date(m.trainedAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</option>)}
              </select>
            </div>
            <div className="small muted">
              Trained on {model.trainingSummary.own} own labels ({model.trainingSummary.ownPositives} overuse) + {model.trainingSummary.others} other-user rows · threshold {model.threshold} · intercept {model.intercept}
            </div>
            {model.rationale && <p className="small">“{model.rationale}”</p>}
            <table className="weights">
              <tbody>
                {FEATURES.map((f) => {
                  const w = model.weights[f.name];
                  const pw = prevModel?.weights[f.name];
                  return (
                    <tr key={f.name}>
                      <td>{f.label}</td>
                      <td className="bar-cell">
                        <div className="bar-axis">
                          <div className={`bar ${w >= 0 ? 'pos' : 'neg'}`} style={{ width: `${(Math.abs(w) / maxW) * 50}%`, [w >= 0 ? 'left' : 'right']: '50%' } as React.CSSProperties} />
                        </div>
                      </td>
                      <td className="num">{w.toFixed(2)}{pw !== undefined && <span className="muted"> ({w - pw >= 0 ? '+' : ''}{(w - pw).toFixed(2)})</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="small muted">Weights on standardised features; orange raises the overuse estimate, blue lowers it. Brackets: change from previous version.</div>
          </>
        )}
        {s.trainingData && (
          <div className="small muted">Training data v{s.trainingData.version}: {s.trainingData.ownCount} own rows (weight ×4, decaying with a 7-day half-life) + {s.trainingData.otherCount} rows from other users.</div>
        )}
      </section>

      <section>
        <h2>Interventions</h2>
        {s.interventions.length === 0 && <p className="muted">None yet.</p>}
        <ul className="iv-list">
          {s.interventions.slice().reverse().slice(0, 12).map((iv) => (
            <li key={iv.id}>
              <b>{appById(iv.appId)?.name}</b> {new Date(iv.simTime).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })} · p={iv.prediction.probability} · v{iv.modelVersion}
              <span className="muted"> · feedback {iv.feedback ?? '—'} · {iv.appAccess ?? 'open'}</span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Event log</h2>
        <ul className="log">
          {s.log.slice().reverse().map((l, i) => (
            <li key={i}><span className="muted">{new Date(l.simTime).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span> {l.msg}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
