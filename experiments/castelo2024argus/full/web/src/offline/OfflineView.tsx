/** Offline mode: process 3 (find & load), then processes 4, 5, 6 on the loaded session_1. */
import { useEffect, useState } from "react";
import type { Session } from "../../../shared/types.ts";
import { SessionBrowser } from "./SessionBrowser.tsx";
import { SpatialView } from "./spatial/SpatialView.tsx";
import { TemporalView } from "./temporal/TemporalView.tsx";

export function OfflineView({ initialSession }: { initialSession: string | null }) {
  const [sessionId, setSessionId] = useState<string | null>(initialSession);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(false);
  const [browserOpen, setBrowserOpen] = useState(true);
  /** timestamp_1 — shared between temporal and spatial views */
  const [timestamp, setTimestamp] = useState(0);

  useEffect(() => {
    if (!sessionId) return;
    setLoading(true);
    fetch(`/api/sessions/${sessionId}`)
      .then((r) => r.json())
      .then((s: Session) => {
        setSession(s);
        setTimestamp(0);
        setBrowserOpen(false);
      })
      .finally(() => setLoading(false));
  }, [sessionId]);

  return (
    <div className="offline">
      <div className={`browser-wrap ${browserOpen ? "" : "collapsed"}`}>
        <div className="browser-head" onClick={() => setBrowserOpen((o) => !o)}>
          <h3>Recorded sessions {browserOpen ? "▾" : "▸"}</h3>
          {session && (
            <span className="muted">
              loaded: <b>{session.meta.name}</b> · {session.meta.durationSec}s · {session.meta.inferenceCount} model cycles
            </span>
          )}
          {loading && <span className="muted"> loading…</span>}
        </div>
        {browserOpen && <SessionBrowser selected={sessionId} onSelect={setSessionId} />}
      </div>
      {session ? (
        <div className="analysis">
          <TemporalView key={session.meta.id} session={session} timestamp={timestamp} setTimestamp={setTimestamp} />
          <SpatialView key={`s-${session.meta.id}`} session={session} timestamp={timestamp} setTimestamp={setTimestamp} />
        </div>
      ) : (
        <div className="empty">Select a recorded session above to inspect it.</div>
      )}
    </div>
  );
}
