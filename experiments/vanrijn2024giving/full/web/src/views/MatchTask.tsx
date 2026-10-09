// Process 1 [human select]: listen and choose one value for the parameter being adjusted.
import { useEffect, useRef, useState } from 'react';
import { dimensionLabel, type Effect, type MatchTrial } from '../../../shared/types';
import { api } from '../api';

export default function MatchTask({ participant }: { participant: string }) {
  const [trial, setTrial] = useState<MatchTrial | null | undefined>(undefined);
  const [index, setIndex] = useState<number | null>(null);
  const [listened, setListened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const audio = useRef<HTMLAudioElement>(new Audio());
  const pollTimer = useRef<number | undefined>(undefined);

  const load = async (retry = false) => {
    window.clearTimeout(pollTimer.current);
    setError(null);
    try {
      const t = await api<MatchTrial | null>(`/api/match/next?participant=${participant}${retry ? '&retry=1' : ''}`);
      setTrial(t);
      if (t && !t.ready && !t.error) pollTimer.current = window.setTimeout(() => poll(t.robot.id), 1500);
      if (t) {
        const cur = t.options.findIndex((o) => o.value === t.current);
        setIndex((prev) => (prev === null ? (cur >= 0 ? cur : Math.floor(t.options.length / 2)) : prev));
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const poll = async (robotId: string) => {
    const t = await api<MatchTrial>(`/api/match/trial/${robotId}`).catch(() => null);
    if (!t) return;
    setTrial(t);
    if (!t.ready && !t.error) pollTimer.current = window.setTimeout(() => poll(robotId), 1500);
  };

  useEffect(() => {
    load();
    const a = audio.current;
    return () => {
      window.clearTimeout(pollTimer.current);
      a.pause();
    };
  }, [participant]);

  const play = (i: number) => {
    const url = trial?.options[i]?.audioUrl;
    if (!url) return;
    audio.current.pause();
    audio.current.src = url;
    audio.current.currentTime = 0;
    audio.current.play().catch(() => {});
    setListened(true);
  };

  const choose = (i: number) => {
    setIndex(i);
    play(i);
  };

  const submit = async () => {
    if (!trial || index === null) return;
    setSubmitting(true);
    try {
      await api('/api/match/choice', {
        body: { participant, robotId: trial.robot.id, iteration: trial.iteration, value: trial.options[index].value },
      });
      setIndex(null);
      setListened(false);
      await load();
    } catch (e) {
      setError((e as Error).message);
      await load();
    } finally {
      setSubmitting(false);
    }
  };

  if (trial === undefined) return <p className="muted">Loading…</p>;
  if (trial === null)
    return (
      <div className="empty">
        <h2>All done</h2>
        <p>There is no robot left that needs your voice choice right now. Thank you!</p>
        {error && <p className="error">{error}</p>}
        <button onClick={() => load()}>Check again</button>
      </div>
    );

  const isEffect = trial.dimension.kind === 'effect';
  const fmt = (v: number | Effect) =>
    typeof v === 'string' ? v : trial.dimension.kind === 'speed' ? `${v}×` : v.toFixed(2);

  return (
    <div className="task match">
      <div className="task-head">
        <h2>Which voice fits this robot best?</h2>
        <p className="muted">
          Robot <b>{trial.robot.name}</b> · iteration {trial.iteration + 1} of {trial.totalIterations} · responses {trial.responses}/
          {trial.responsesNeeded}
        </p>
      </div>
      <div className="match-grid">
        <img className="robot-large" src={trial.robot.imageUrl} alt={trial.robot.name} />
        <div className="match-controls">
          <p className="sentence">“{trial.sentence}”</p>
          <h3>{dimensionLabel(trial.dimension)}</h3>
          {!trial.ready && !trial.error && (
            <div className="loading">
              <span className="spinner" /> Synthesising {trial.options.length} voice variants…
            </div>
          )}
          {trial.error && (
            <div className="error">
              Voice synthesis failed: {trial.error} <button onClick={() => load(true)}>Regenerate</button>
            </div>
          )}
          {trial.ready && !isEffect && (
            <div className="slider-block">
              <input
                type="range"
                min={0}
                max={trial.options.length - 1}
                step={1}
                value={index ?? 0}
                onChange={(e) => choose(Number(e.target.value))}
                list="ticks"
              />
              <datalist id="ticks">
                {trial.options.map((_, i) => (
                  <option key={i} value={i} />
                ))}
              </datalist>
              <div className="ticks">
                {trial.options.map((o, i) => (
                  <span key={i} className={i === index ? 'on' : ''}>
                    {fmt(o.value)}
                  </span>
                ))}
              </div>
              <button className="ghost" onClick={() => index !== null && play(index)}>
                ▶ Play again
              </button>
            </div>
          )}
          {trial.ready && isEffect && (
            <div className="effect-grid">
              {trial.options.map((o, i) => (
                <button key={i} className={'effect ' + (i === index ? 'active' : '')} onClick={() => choose(i)}>
                  ▶ {String(o.value)}
                </button>
              ))}
            </div>
          )}
          <p className="muted small">
            Move the slider (or click a button) to hear each version. Choose the one that best matches the robot's appearance.
          </p>
          {error && <p className="error">{error}</p>}
          <button className="primary" disabled={!trial.ready || !listened || index === null || submitting} onClick={submit}>
            {submitting ? 'Saving…' : 'Submit choice'}
          </button>
        </div>
      </div>
    </div>
  );
}
