// The system's own app on the phone: choose monitored apps (process 1), status, and usage history (process 4).
import { useEffect, useState } from 'react';
import { AVAILABLE_APPS, appById } from '../../../shared/apps.ts';
import type { PublicState } from '../../../shared/types.ts';
import { api, type HistoryItem } from '../api.ts';

type Tab = 'apps' | 'status' | 'history';

export function GuardApp({ server, onStateChange, refresh }: { server: PublicState; onStateChange: (s: PublicState) => void; refresh: () => void }) {
  const [tab, setTab] = useState<Tab>(server.phase === 'setup' ? 'apps' : 'status');
  return (
    <div className="guard">
      <div className="guard-header">Overuse Guard</div>
      <div className="tabs">
        {(['apps', 'status', 'history'] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'apps' ? 'Apps' : t === 'status' ? 'Status' : 'History'}
          </button>
        ))}
      </div>
      <div className="guard-body">
        {tab === 'apps' && <AppsTab server={server} onStateChange={onStateChange} />}
        {tab === 'status' && <StatusTab server={server} onStateChange={onStateChange} />}
        {tab === 'history' && <HistoryTab refresh={refresh} />}
      </div>
    </div>
  );
}

/** [human select] available_apps → monitored_apps */
function AppsTab({ server, onStateChange }: { server: PublicState; onStateChange: (s: PublicState) => void }) {
  const [chosen, setChosen] = useState<string[]>(server.monitoredApps);
  const dirty = chosen.join() !== server.monitoredApps.join();
  return (
    <div>
      <p className="muted">Choose the apps you want help with. Overuse Guard will watch how you use them.</p>
      <ul className="check-list">
        {AVAILABLE_APPS.map((a) => (
          <li key={a.id}>
            <label>
              <input type="checkbox" checked={chosen.includes(a.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, a.id] : chosen.filter((x) => x !== a.id))} />
              <span className="mini-glyph" style={{ background: a.color }} /> {a.name} <span className="muted">· {a.category}</span>
            </label>
          </li>
        ))}
      </ul>
      <button className="btn" disabled={!dirty || chosen.length === 0} onClick={async () => onStateChange(await api.setMonitoredApps(AVAILABLE_APPS.map((a) => a.id).filter((id) => chosen.includes(id))))}>
        Save ({chosen.length} monitored)
      </button>
    </div>
  );
}

function StatusTab({ server, onStateChange }: { server: PublicState; onStateChange: (s: PublicState) => void }) {
  const model = server.models[server.models.length - 1];
  const n = server.ownLabelCount;
  return (
    <div>
      {server.phase === 'setup' && <p>Pick apps to monitor in the <b>Apps</b> tab to start.</p>}
      {server.phase === 'labeling' && (
        <>
          <p><b>Learning phase.</b> Use your apps normally. When you open a monitored app, and every 5 minutes while using it, we'll ask whether it's overuse.</p>
          <div className="progress"><div style={{ width: `${Math.min(100, (n / server.labelsNeeded) * 100)}%` }} /></div>
          <p className="muted">{n} of {server.labelsNeeded} labels — your personal model trains automatically when done.</p>
          <button className="btn" disabled={n < server.minLabelsToTrain || server.training.status === 'running'} onClick={async () => onStateChange(await api.train())}>
            Train now
          </button>
        </>
      )}
      {server.training.status === 'running' && <p className="busy">Training your model… ({server.training.reason})</p>}
      {server.training.status === 'error' && <p className="error">Training failed: {server.training.error}</p>}
      {model && (
        <>
          <p><b>Active.</b> Personal model v{model.version} protects {server.monitoredApps.map((a) => appById(a)?.name).join(', ')}.</p>
          <p className="muted">It retrains every night from your feedback. Labels so far: {n}.</p>
        </>
      )}
    </div>
  );
}

/** Process 4: [tool_4 extract] app_usage_history → [human assign] retrospective_labels */
function HistoryTab({ refresh }: { refresh: () => void }) {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const load = () => api.history().then(setItems);
  useEffect(() => { load(); }, []);
  if (!items) return <p className="muted">Loading…</p>;
  if (items.length === 0) return <p className="muted">No app sessions yet.</p>;
  return (
    <div>
      <p className="muted">Missed a moment of overuse? Label past sessions here.</p>
      <ul className="history">
        {items.map((s) => {
          const app = appById(s.appId);
          const mins = Math.max(0, Math.round(((s.end ?? s.start) - s.start) / 60_000));
          const retro = s.labels.find((l) => l.source === 'retrospective');
          const other = s.labels.filter((l) => l.source !== 'retrospective');
          return (
            <li key={s.id}>
              <div className="history-row">
                <span className="mini-glyph" style={{ background: app?.color }} />
                <span className="history-app">{app?.name}</span>
                <span className="muted">{new Date(s.start).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })} · {mins} min</span>
              </div>
              {other.length > 0 && <div className="muted small">{other.map((l) => `${l.source === 'feedback' ? 'feedback' : 'labelled'}: ${l.overuse ? 'overuse' : 'not overuse'}`).join(' · ')}</div>}
              <div className="btn-row small">
                <button className={`btn toggle ${retro?.overuse === true ? 'on' : ''}`} onClick={async () => { await api.retroLabel(s.id, true); load(); refresh(); }}>Overuse</button>
                <button className={`btn toggle ${retro?.overuse === false ? 'on' : ''}`} onClick={async () => { await api.retroLabel(s.id, false); load(); refresh(); }}>Not overuse</button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
