import { useEffect, useState } from 'react';
import { dimensionLabel, type MatchChain, type PerceptualFactors, type RatingTable, type Robot, type Settings } from '../../../shared/types';
import { api } from '../api';
import AttributeSelect from './AttributeSelect';

interface State {
  settings: Settings;
  robots: Robot[];
  sentences: string[];
  matchChains: Record<string, MatchChain>;
  attributes: string[];
  tagProgress: { itemId: string; modality: string; participants: number; tags: number; removed: number; done: boolean }[];
  ratingCounts: { image: number; voice: number };
  hasFactors: boolean;
}

type Tab = 'progress' | 'attributes' | 'ratings' | 'factors' | 'settings';

export default function Researcher() {
  const [tab, setTab] = useState<Tab>('progress');
  const [state, setState] = useState<State | null>(null);
  const reload = () => api<State>('/api/state').then(setState);
  useEffect(() => {
    reload();
  }, [tab]);

  return (
    <div className="page">
      <nav className="tabs">
        {(
          [
            ['progress', 'Progress (1–3)'],
            ['attributes', 'Attributes (4)'],
            ['ratings', 'Ratings (5–6)'],
            ['factors', 'Factors (7)'],
            ['settings', 'Settings & content'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
        <button className="ghost" onClick={reload}>
          ↻ Refresh
        </button>
      </nav>
      {state && tab === 'progress' && <Progress state={state} />}
      {tab === 'attributes' && <AttributeSelect />}
      {tab === 'ratings' && <Ratings />}
      {tab === 'factors' && <Factors />}
      {state && tab === 'settings' && <SettingsView state={state} onSaved={reload} />}
    </div>
  );
}

function fmtCfg(c: MatchChain['config']) {
  return `[${c.dims.map((d) => d.toFixed(2)).join(', ')}] · ${c.speed}× · ${c.effect}`;
}

function Progress({ state }: { state: State }) {
  const [open, setOpen] = useState<string | null>(null);
  const tp = (m: string, id: string) => state.tagProgress.find((t) => t.modality === m && t.itemId === id);
  return (
    <table className="data">
      <thead>
        <tr>
          <th>Robot</th>
          <th>Voice matching</th>
          <th>Current voice config</th>
          <th>Final voice</th>
          <th>Image tags</th>
          <th>Voice tags</th>
        </tr>
      </thead>
      <tbody>
        {state.robots.map((r) => {
          const c = state.matchChains[r.id];
          const rec = c.history[c.iteration];
          const it = tp('image', r.id);
          const vt = tp('voice', r.id);
          return [
            <tr key={r.id}>
              <td>
                <img className="thumb" src={r.imageUrl} alt="" /> {r.name}
              </td>
              <td>
                {c.done ? (
                  <span className="ok">done</span>
                ) : (
                  <>
                    iter {c.iteration + 1}/{state.settings.iterations} · {rec?.choices.length ?? 0}/{state.settings.responsesPerIteration}
                  </>
                )}
                <div className="bar">
                  <div style={{ width: `${(100 * Math.min(c.iteration, state.settings.iterations)) / state.settings.iterations}%` }} />
                </div>
                {c.history.length > 0 && (
                  <button className="link" onClick={() => setOpen(open === r.id ? null : r.id)}>
                    {open === r.id ? 'hide' : 'show'} rounds
                  </button>
                )}
              </td>
              <td className="mono small">{fmtCfg(c.config)}</td>
              <td>{c.finalVoiceUrl ? <audio controls src={c.finalVoiceUrl} /> : c.done ? 'rendering…' : '—'}</td>
              <td>{it ? `${it.participants}/${state.settings.tagParticipantsTarget} · ${it.tags} tags${it.removed ? ` (${it.removed} removed)` : ''}` : '—'}</td>
              <td>{vt ? `${vt.participants}/${state.settings.tagParticipantsTarget} · ${vt.tags} tags` : '—'}</td>
            </tr>,
            open === r.id && (
              <tr key={r.id + '-h'} className="history">
                <td colSpan={6}>
                  <table className="data inner">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Parameter</th>
                        <th>Choices</th>
                        <th>Config after</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.history.map((h) => (
                        <tr key={h.iteration}>
                          <td>{h.iteration + 1}</td>
                          <td>{dimensionLabel(h.dimension)}</td>
                          <td className="mono small">{h.choices.map((x) => String(x.value)).join(', ')}</td>
                          <td className="mono small">{h.after ? fmtCfg(h.after) : '(collecting)'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </td>
              </tr>
            ),
          ];
        })}
      </tbody>
    </table>
  );
}

function Heat({ table, robots }: { table: RatingTable; robots: Robot[] }) {
  if (!table.attributes.length) return <p className="muted">No attributes selected yet.</p>;
  const name = (id: string) => robots.find((r) => r.id === id)?.name ?? id;
  return (
    <div className="scroll-x">
      <table className="heat">
        <thead>
          <tr>
            <th />
            {table.attributes.map((a) => (
              <th key={a} className="rot">
                <span>{a}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.items.map((id, i) => (
            <tr key={id}>
              <th>{name(id)}</th>
              {table.means[i].map((m, j) => (
                <td
                  key={j}
                  title={m == null ? 'no ratings' : `${table.attributes[j]}: ${m.toFixed(2)} (n=${table.counts[i][j]})`}
                  style={{ background: m == null ? '#f5f7fa' : `rgba(42, 107, 196, ${(m - 1) / 4})`, color: m != null && m > 3.5 ? '#fff' : '#243b53' }}
                >
                  {m == null ? '' : m.toFixed(1)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Ratings() {
  const [img, setImg] = useState<RatingTable | null>(null);
  const [voice, setVoice] = useState<RatingTable | null>(null);
  const [robots, setRobots] = useState<Robot[]>([]);
  useEffect(() => {
    api<RatingTable>('/api/ratings/image/table').then(setImg);
    api<RatingTable>('/api/ratings/voice/table').then(setVoice);
    api<State>('/api/state').then((s) => setRobots(s.robots));
  }, []);
  return (
    <div>
      <h3>
        Robot appearance ratings (image_ratings) <a href="/api/ratings/image/raw.csv">raw CSV</a>
      </h3>
      {img && <Heat table={img} robots={robots} />}
      <h3>
        Robot voice ratings (voice_ratings) <a href="/api/ratings/voice/raw.csv">raw CSV</a>
      </h3>
      {voice && <Heat table={voice} robots={robots} />}
    </div>
  );
}

function Factors() {
  const [f, setF] = useState<PerceptualFactors | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<PerceptualFactors | null>('/api/factors').then(setF);
  }, []);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setF(await api<PerceptualFactors>('/api/factors', { method: 'POST' }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <p>
        Factor analysis (principal axis, Varimax rotation) of the aggregated robot appearance ratings. The factors span the perceptual space used
        by the designer's attribute sliders.
      </p>
      <button className="primary" onClick={run} disabled={busy}>
        {busy ? 'Running…' : f ? 'Re-run factor analysis' : 'Run factor analysis'}
      </button>
      {error && <p className="error">{error}</p>}
      {f && (
        <div className="scroll-x">
          <p className="muted small">Computed {new Date(f.createdAt).toLocaleString()} · {f.names.length} factors · {Object.keys(f.robotScores).length} robots</p>
          <table className="heat loadings">
            <thead>
              <tr>
                <th>Attribute</th>
                {f.names.map((n, k) => (
                  <th key={k}>
                    F{k + 1}
                    <div className="muted small">{n}</div>
                    <div className="muted small">{(f.variance[k] * 100).toFixed(0)}% var</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {f.attributes.map((a, i) => (
                <tr key={a}>
                  <th>{a}</th>
                  {f.loadings[i].map((l, k) => (
                    <td key={k} style={{ background: l >= 0 ? `rgba(42,107,196,${Math.min(1, Math.abs(l))})` : `rgba(214,69,65,${Math.min(1, Math.abs(l))})`, color: Math.abs(l) > 0.5 ? '#fff' : '#243b53' }}>
                      {l.toFixed(2)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SettingsView({ state, onSaved }: { state: State; onSaved: () => void }) {
  const [s, setS] = useState<Settings>(state.settings);
  const [sentences, setSentences] = useState(state.sentences.join('\n'));
  const [msg, setMsg] = useState<string | null>(null);
  const fields: [keyof Settings, string][] = [
    ['responsesPerIteration', 'Participants per matching iteration (median of …)'],
    ['iterations', 'Matching iterations per robot'],
    ['tagParticipantsTarget', 'Annotators per image / voice'],
    ['attributesTarget', 'Target number of attributes'],
    ['attributesPerRater', 'Attributes rated per participant'],
    ['factors', 'Number of perceptual factors'],
  ];
  const save = async () => {
    await api('/api/settings', { method: 'PUT', body: s });
    await api('/api/sentences', { method: 'PUT', body: { sentences: sentences.split('\n') } });
    setMsg('Saved.');
    onSaved();
  };
  const upload = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const res = await fetch('/api/robots', { method: 'POST', body: new FormData(e.currentTarget) });
    const data = await res.json();
    setMsg(res.ok ? `Added robot ${data.name}.` : data.error);
    onSaved();
  };
  return (
    <div className="settings">
      <section>
        <h3>Study parameters</h3>
        {fields.map(([k, label]) => (
          <label key={k} className="field">
            <span>{label}</span>
            <input type="number" min={1} value={s[k]} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} />
          </label>
        ))}
        <p className="muted small">Lower the thresholds (e.g. 1 participant, 3 iterations) to try the whole pipeline alone.</p>
      </section>
      <section>
        <h3>Sentences the voices speak</h3>
        <textarea rows={6} value={sentences} onChange={(e) => setSentences(e.target.value)} />
        <button className="primary" onClick={save}>
          Save settings
        </button>
      </section>
      <section>
        <h3>Add a robot image</h3>
        <form onSubmit={upload}>
          <input name="name" placeholder="Robot name" required />
          <input name="image" type="file" accept=".png,.jpg,.jpeg,.svg,.webp" required />
          <button type="submit">Upload</button>
        </form>
      </section>
      {msg && <p className="ok">{msg}</p>}
    </div>
  );
}
