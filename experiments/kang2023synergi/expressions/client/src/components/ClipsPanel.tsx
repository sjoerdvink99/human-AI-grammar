// Process 2 entry: [human select] saved_clips -> selected_clips, then run the thread pipeline.
import type { Clip, JobStatus } from "../../../shared/types";

interface Props {
  clips: Clip[];
  selectedIds: string[];
  job?: JobStatus;
  onToggle: (id: string) => void;
  onRemove: (id: string) => void;
  onFindThreads: () => void;
}

export function ClipsPanel({ clips, selectedIds, job, onToggle, onRemove, onFindThreads }: Props) {
  const running = job?.state === "running";
  return (
    <section className="panel clips">
      <div className="panel-head">
        <h3>Clips ({clips.length})</h3>
        <button className="primary" disabled={!selectedIds.length || running} onClick={onFindThreads}>
          {running ? "Finding threads…" : `Find threads from ${selectedIds.length} clip${selectedIds.length === 1 ? "" : "s"}`}
        </button>
      </div>
      {!clips.length && <div className="empty">No clips yet.</div>}
      <ul className="clip-list">
        {clips.map((c) => (
          <li key={c.id} className={selectedIds.includes(c.id) ? "on" : ""}>
            <label>
              <input type="checkbox" checked={selectedIds.includes(c.id)} onChange={() => onToggle(c.id)} />
              <span>
                “{c.text.length > 220 ? c.text.slice(0, 220) + "…" : c.text}”
                <small>
                  {c.paperTitle} · {c.cites.length ? `${c.cites.length} cited ref(s)` : "no citations — the paper itself is the seed"}
                </small>
              </span>
            </label>
            <button className="icon" title="Delete clip" onClick={() => onRemove(c.id)}>
              ✕
            </button>
          </li>
        ))}
      </ul>
      {job && (
        <div className={`joblog ${job.state}`}>
          {job.log.map((l, i) => (
            <div key={i}>
              <code>{l.step}</code> {l.msg}
            </div>
          ))}
          {running && <div className="spinner">working…</div>}
        </div>
      )}
    </section>
  );
}
