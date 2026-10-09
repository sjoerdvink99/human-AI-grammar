// Processes 8 & 9: interactive voice prediction tool.
import { useEffect, useMemo, useState } from 'react';
import type { Candidate, MatchChain, PerceptualFactors, Robot } from '../../../shared/types';
import { api, download } from '../api';

interface State {
  robots: Robot[];
  matchChains: Record<string, MatchChain>;
}

export default function Designer() {
  const [tab, setTab] = useState<'robot' | 'profile'>('robot');
  return (
    <div className="page">
      <nav className="tabs">
        <button className={tab === 'robot' ? 'active' : ''} onClick={() => setTab('robot')}>
          Find voices using a similar robot
        </button>
        <button className={tab === 'profile' ? 'active' : ''} onClick={() => setTab('profile')}>
          Find voices using perceptual attributes
        </button>
      </nav>
      {tab === 'robot' ? <ByRobot /> : <ByProfile />}
    </div>
  );
}

function Candidates({ items, filename, emptyText }: { items: Candidate[] | null; filename: string; emptyText: string }) {
  if (items === null) return null;
  if (!items.length) return <p className="muted">{emptyText}</p>;
  return (
    <div className="candidates">
      <div className="row-between">
        <h3>Voice candidates</h3>
        <button onClick={() => download(filename, items.map((c) => ({ robot: c.robot.name, similarity: Number(c.similarity.toFixed(4)), voice_config: c.config })))}>
          ⬇ Download configurations
        </button>
      </div>
      {items.map((c, i) => (
        <div key={c.robot.id} className="cand">
          <span className="rank">{i + 1}</span>
          <img className="thumb" src={c.robot.imageUrl} alt="" />
          <div className="cand-body">
            <div className="row-between">
              <b>Voice of {c.robot.name}</b>
              <span className="sim">
                <span className="simbar">
                  <span style={{ width: `${c.similarity * 100}%` }} />
                </span>
                {(c.similarity * 100).toFixed(0)}%
              </span>
            </div>
            <div className="mono small muted">
              dims [{c.config.dims.map((d) => d.toFixed(2)).join(', ')}] · speed {c.config.speed}× · effect {c.config.effect}
            </div>
            {c.voiceUrl ? <audio controls src={c.voiceUrl} /> : <span className="muted small">audio rendering…</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

function ByRobot() {
  const [state, setState] = useState<State | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [cands, setCands] = useState<Candidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<State>('/api/state').then(setState);
  }, []);
  const robots = useMemo(() => (state?.robots ?? []).filter((r) => r.name.toLowerCase().includes(query.toLowerCase())), [state, query]);

  const select = async (id: string) => {
    setSelected(id);
    setCands(null);
    setError(null);
    try {
      setCands(await api<Candidate[]>(`/api/predict/robot/${id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="designer">
      <div>
        <p>Pick the existing robot that looks most like the robot you are designing.</p>
        <input className="search" placeholder="Search robots…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="gallery">
          {robots.map((r) => (
            <button key={r.id} className={'gal-item ' + (selected === r.id ? 'active' : '')} onClick={() => select(r.id)}>
              <img src={r.imageUrl} alt={r.name} />
              <span>
                {r.name}
                {state?.matchChains[r.id]?.done ? ' ✓' : ''}
              </span>
            </button>
          ))}
        </div>
        <p className="muted small">✓ = robot has a matched voice</p>
      </div>
      <div>
        {!selected && <p className="muted">Select a robot to see voice suggestions.</p>}
        {error && <p className="error">{error}</p>}
        <Candidates items={cands} filename="voice-candidates-by-robot.json" emptyText="No matched voices exist yet. Complete voice matching (process 1) for some robots first." />
      </div>
    </div>
  );
}

function ByProfile() {
  const [f, setF] = useState<PerceptualFactors | null | undefined>(undefined);
  const [profile, setProfile] = useState<number[]>([]);
  const [cands, setCands] = useState<Candidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<PerceptualFactors | null>('/api/factors').then((x) => {
      setF(x);
      if (x) setProfile(x.names.map(() => 0));
    });
  }, []);

  useEffect(() => {
    if (!f || profile.length !== f.names.length) return;
    const t = setTimeout(() => {
      api<Candidate[]>('/api/predict/profile', { body: { profile } })
        .then((c) => {
          setCands(c);
          setError(null);
        })
        .catch((e) => setError(e.message));
    }, 200);
    return () => clearTimeout(t);
  }, [profile, f]);

  if (f === undefined) return <p className="muted">Loading…</p>;
  if (f === null) return <p className="muted">The perceptual factors have not been derived yet. Run the factor analysis (Researcher → Factors) after collecting image ratings.</p>;

  return (
    <div className="designer">
      <div>
        <p>Describe the robot you are designing on the perceptual dimensions below.</p>
        {f.names.map((n, k) => {
          const [lo, hi] = f.scoreRange[k];
          const pad = Math.max(0.5, (hi - lo) * 0.15);
          return (
            <div key={k} className="factor-slider">
              <div className="row-between">
                <b>
                  F{k + 1}: {n}
                </b>
                <span className="mono small">{profile[k]?.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={lo - pad}
                max={hi + pad}
                step={0.01}
                value={profile[k] ?? 0}
                onChange={(e) => setProfile(profile.map((p, i) => (i === k ? Number(e.target.value) : p)))}
              />
              <div className="ticks">
                <span>less</span>
                <span>more</span>
              </div>
            </div>
          );
        })}
        <button className="ghost" onClick={() => setProfile(f.names.map(() => 0))}>
          Reset to average
        </button>
      </div>
      <div>
        {error && <p className="error">{error}</p>}
        <Candidates items={cands} filename="voice-candidates-by-profile.json" emptyText="No matched robot has factor scores yet." />
      </div>
    </div>
  );
}
