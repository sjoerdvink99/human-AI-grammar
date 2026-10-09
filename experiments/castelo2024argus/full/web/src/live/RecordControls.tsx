/** Process 2: record_start_1 / record_stop_1 — [human specify] commands. */
import { useState } from "react";
import type { RecordingStatus, SessionMeta } from "../../../shared/types.ts";

export function RecordControls({
  status,
  now,
  saved,
  onOpen,
  onDismiss,
}: {
  status: RecordingStatus;
  now: number;
  saved: SessionMeta | null;
  onOpen: (id: string) => void;
  onDismiss: () => void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    await fetch("/api/record/start", { method: "POST" });
    setBusy(false);
  };
  const stop = async () => {
    setBusy(true);
    await fetch("/api/record/stop", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim() || undefined }) });
    setName("");
    setBusy(false);
  };
  return (
    <div className="record">
      {status.active ? (
        <>
          <span className="rec-dot" /> REC {status.startedAt !== null ? ((now - status.startedAt) / 1000).toFixed(0) : 0} s · {status.samples} samples · {status.inferences} model cycles
          <input placeholder="session name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="stop" disabled={busy} onClick={stop}>
            ■ Stop recording
          </button>
        </>
      ) : (
        <button className="rec" disabled={busy} onClick={start}>
          ● Start recording
        </button>
      )}
      {saved && (
        <span className="saved">
          Saved “{saved.name}” ({saved.durationSec}s).
          <button onClick={() => onOpen(saved.id)}>Open in offline analysis →</button>
          <button className="link" onClick={onDismiss}>
            ✕
          </button>
        </span>
      )}
    </div>
  );
}
