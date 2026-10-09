// A selected session (output of Process 3), shared by Processes 4, 5 and 6.
// video and the playhead (timestamp) are shared state across the three views.
import { useEffect, useState } from "react";
import { api, fmtTime } from "../api.ts";
import type { Session, TimelineTrack } from "../../shared/types.ts";
import { TemporalView } from "./TemporalView.tsx";
import { PanoramaView } from "./PanoramaView.tsx";
import { SpatialView } from "./SpatialView.tsx";

export interface VideoManifest {
  fps: number;
  duration: number;
  frames: { i: number; t: number; url: string; gaze: [number, number] }[];
}
export interface LoadedSession {
  session: Omit<Session, "frames">;
  video: VideoManifest;
  timeline: TimelineTrack[];
}
export interface Playback {
  t: number;
  setT: (t: number) => void;
  playing: boolean;
  setPlaying: (p: boolean) => void;
}

export type Tab = "temporal" | "panorama" | "spatial";

export function SessionView({ id, tab, onTab, onBack }: { id: string; tab: Tab; onTab: (t: Tab) => void; onBack: () => void }) {
  const [data, setData] = useState<LoadedSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    api<LoadedSession>(`/api/sessions/${id}`).then(setData).catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => {
    if (!playing || !data) return;
    let last = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setT((cur) => {
        const next = cur + dt;
        if (next >= data.video.duration) { setPlaying(false); return data.video.duration; }
        return next;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, data]);

  if (error) return <div className="banner error">{error}</div>;
  if (!data) return <div className="loading">Loading session…</div>;
  const pb: Playback = { t, setT: (x) => setT(Math.max(0, Math.min(data.video.duration, x))), playing, setPlaying };
  const s = data.session;

  return (
    <div className="session-view">
      <div className="toolbar">
        <button className="ghost" onClick={onBack}>← Sessions</button>
        <h2>{s.name}</h2>
        <span className="muted small">{new Date(s.startedAt).toLocaleString()} · {fmtTime(s.duration)} · {s.frameCount} frames · {s.perceptionCount} perception cycles</span>
        <span className="spacer" />
        <nav className="tabs">
          {(["temporal", "panorama", "spatial"] as Tab[]).map((x) => (
            <button key={x} className={tab === x ? "active" : ""} onClick={() => onTab(x)}>{x[0].toUpperCase() + x.slice(1)}</button>
          ))}
        </nav>
      </div>
      {tab === "temporal" && <TemporalView data={data} pb={pb} />}
      {tab === "panorama" && <PanoramaView data={data} pb={pb} />}
      {tab === "spatial" && <SpatialView data={data} pb={pb} onShowInTimeline={(x) => { pb.setT(x); onTab("temporal"); }} />}
    </div>
  );
}
