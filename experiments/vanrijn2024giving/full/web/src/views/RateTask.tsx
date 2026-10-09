// Processes 5 & 6 [human evaluate]: rate five random attributes on five-point sliders.
import { useEffect, useState } from 'react';
import type { Robot, TagModality } from '../../../shared/types';
import { api } from '../api';

interface Task {
  robot: Robot;
  voiceUrl: string | null;
  attributes: string[];
  error?: string;
}

const LABELS = ['not at all', 'slightly', 'moderately', 'very', 'extremely'];

export default function RateTask({ participant, modality }: { participant: string; modality: TagModality }) {
  const [task, setTask] = useState<Task | null | undefined>(undefined);
  const [values, setValues] = useState<Record<string, number>>({});
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setError(null);
    setValues({});
    setTouched(new Set());
    try {
      const t = await api<Task | null>(`/api/ratings/${modality}/next?participant=${participant}`);
      setTask(t);
      if (t?.attributes) setValues(Object.fromEntries(t.attributes.map((a) => [a, 3])));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    load();
  }, [participant, modality]);

  if (task === undefined) return <p className="muted">Loading…</p>;
  if (task === null || task.error)
    return (
      <div className="empty">
        <h2>Nothing to rate</h2>
        <p>{task?.error ?? (modality === 'voice' ? 'No matched voices are left for you to rate.' : 'You have rated all robots.')}</p>
        <button onClick={load}>Check again</button>
      </div>
    );

  const submit = async () => {
    try {
      await api(`/api/ratings/${modality}/submit`, { body: { participant, itemId: task.robot.id, values } });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="task">
      <div className="task-head">
        <h2>{modality === 'image' ? 'How does this robot look?' : 'How does this voice sound?'}</h2>
      </div>
      <div className="tag-grid">
        <div className="stimulus">
          {modality === 'image' ? (
            <img className="robot-large" src={task.robot.imageUrl} alt="robot" />
          ) : (
            <div className="voice-card">
              <div className="speaker-icon">🔊</div>
              <audio controls src={task.voiceUrl ?? undefined} />
            </div>
          )}
        </div>
        <div className="tag-panel">
          {task.attributes.map((a) => (
            <div key={a} className="rating-row">
              <div className="rating-label">
                <b>{a}</b> <span className="muted">— {LABELS[values[a] - 1]}</span>
              </div>
              <input
                type="range"
                min={1}
                max={5}
                step={1}
                value={values[a]}
                onChange={(e) => {
                  setValues({ ...values, [a]: Number(e.target.value) });
                  setTouched(new Set(touched).add(a));
                }}
              />
              <div className="ticks five">
                {LABELS.map((l) => (
                  <span key={l}>{l}</span>
                ))}
              </div>
            </div>
          ))}
          <p className="muted small">Move every slider at least once ({touched.size}/{task.attributes.length}).</p>
          {error && <p className="error">{error}</p>}
          <button className="primary" disabled={touched.size < task.attributes.length} onClick={submit}>
            Submit ratings
          </button>
        </div>
      </div>
    </div>
  );
}
