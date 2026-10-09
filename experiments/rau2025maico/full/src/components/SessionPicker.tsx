import { useStore } from '../store.ts';

/** Chooses which generation sessions form the current collection of monophonic samples. */
export function SessionPicker() {
  const { sessions, activeSessions, samples, set } = useStore();
  if (sessions.length === 0) return <p className="muted">Generate samples first (Generate tab).</p>;
  return (
    <div className="session-picker">
      <h2>Collection</h2>
      {sessions.map((s) => (
        <label key={s.id} className="check">
          <input
            type="checkbox"
            checked={activeSessions.includes(s.id)}
            onChange={(e) => set({ activeSessions: e.target.checked ? [...activeSessions, s.id] : activeSessions.filter((x) => x !== s.id), selectedIds: [] })}
          />
          Session {s.id}: {s.primer.name} <span className="muted small">({samples.filter((x) => x.session === s.id).length})</span>
        </label>
      ))}
    </div>
  );
}
