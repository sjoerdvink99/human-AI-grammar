// Processes 2 & 3: [human assign] propose tags, [human evaluate] rate/flag existing tags, [human assign] add new tags.
import { useEffect, useState } from 'react';
import type { Robot, TagFeedback, TagModality } from '../../../shared/types';
import { api } from '../api';

interface Task {
  robot: Robot;
  voiceUrl: string | null;
  modality: TagModality;
  tags: { id: string; text: string }[];
  participants: number;
  target: number;
}

export default function TagTask({ participant, modality }: { participant: string; modality: TagModality }) {
  const [task, setTask] = useState<Task | null | undefined>(undefined);
  const [feedback, setFeedback] = useState<Record<string, TagFeedback>>({});
  const [newTags, setNewTags] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setError(null);
    setFeedback({});
    setNewTags([]);
    setDraft('');
    try {
      setTask(await api<Task | null>(`/api/tags/${modality}/next?participant=${participant}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    load();
  }, [participant, modality]);

  const addDraft = () => {
    const parts = draft.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const existing = new Set([...(task?.tags.map((t) => t.text) ?? []), ...newTags]);
    setNewTags([...newTags, ...parts.filter((p) => !existing.has(p))]);
    setDraft('');
  };

  const setFb = (tagId: string, patch: Partial<TagFeedback>) =>
    setFeedback((f) => ({ ...f, [tagId]: { ...(f[tagId] ?? { tagId, rating: null, flag: false }), ...patch } }));

  if (task === undefined) return <p className="muted">Loading…</p>;
  if (task === null)
    return (
      <div className="empty">
        <h2>Nothing to label</h2>
        <p>
          {modality === 'voice'
            ? 'No matched voices are waiting for your labels. Voices become available once a robot finishes voice matching.'
            : 'All robot pictures have enough labels, or you have labelled them all.'}
        </p>
        {error && <p className="error">{error}</p>}
        <button onClick={load}>Check again</button>
      </div>
    );

  const first = task.tags.length === 0;
  const allJudged = task.tags.every((t) => feedback[t.id]?.rating != null || feedback[t.id]?.flag);
  const canSubmit = (first ? newTags.length > 0 : allJudged) && !draft.trim();

  const submit = async () => {
    try {
      await api(`/api/tags/${modality}/submit`, {
        body: { participant, itemId: task.robot.id, feedback: Object.values(feedback), newTags },
      });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="task">
      <div className="task-head">
        <h2>{modality === 'image' ? 'Describe this robot' : 'Describe this robot voice'}</h2>
        <p className="muted">
          {task.participants} of {task.target} people have annotated this {modality === 'image' ? 'robot' : 'voice'}.
        </p>
      </div>
      <div className="tag-grid">
        <div className="stimulus">
          {modality === 'image' ? (
            <img className="robot-large" src={task.robot.imageUrl} alt="robot" />
          ) : (
            <div className="voice-card">
              <div className="speaker-icon">🔊</div>
              <audio controls src={task.voiceUrl ?? undefined} />
              <p className="muted small">Listen to the voice; the robot picture is hidden on purpose.</p>
            </div>
          )}
        </div>
        <div className="tag-panel">
          {!first && (
            <section>
              <h3>Rate the existing words</h3>
              <p className="muted small">How well does each word describe it? Flag words that are inappropriate or nonsense.</p>
              <table className="tag-table">
                <tbody>
                  {task.tags.map((t) => (
                    <tr key={t.id} className={feedback[t.id]?.flag ? 'flagged' : ''}>
                      <td className="tag-text">{t.text}</td>
                      <td>
                        <div className="likert">
                          {[1, 2, 3, 4, 5].map((v) => (
                            <button
                              key={v}
                              className={feedback[t.id]?.rating === v ? 'active' : ''}
                              disabled={feedback[t.id]?.flag}
                              onClick={() => setFb(t.id, { rating: v })}
                            >
                              {v}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td>
                        <label className="flag">
                          <input type="checkbox" checked={!!feedback[t.id]?.flag} onChange={(e) => setFb(t.id, { flag: e.target.checked, rating: null })} /> flag
                        </label>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted small">1 = does not fit · 5 = fits very well</p>
            </section>
          )}
          <section>
            <h3>{first ? 'Which words describe it?' : 'Add words that are missing'}</h3>
            <div className="chip-input">
              {newTags.map((t) => (
                <span key={t} className="chip">
                  {t} <button onClick={() => setNewTags(newTags.filter((x) => x !== t))}>×</button>
                </span>
              ))}
              <input
                value={draft}
                placeholder="type a word and press Enter"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addDraft()}
                maxLength={40}
              />
            </div>
            {draft.trim() && <p className="muted small">Press Enter to add “{draft.trim()}”.</p>}
          </section>
          {error && <p className="error">{error}</p>}
          <button className="primary" disabled={!canSubmit} onClick={submit}>
            Submit
          </button>
        </div>
      </div>
    </div>
  );
}
