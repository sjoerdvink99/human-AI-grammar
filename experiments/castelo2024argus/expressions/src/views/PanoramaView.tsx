// Process 5: session + video -> [human specify] panorama_mode -> [tool compose] panoramic_mosaics*
//            -> [tool translate] panoramic_player
import { useEffect, useState } from "react";
import { api, fmtTime } from "../api.ts";
import { PlaybackBar } from "../components/VideoPlayer.tsx";
import { FRAME_HEIGHT, FRAME_WIDTH, type PanoramaMode, type PanoramicMosaic, type Pose } from "../../shared/types.ts";
import { pixelToPano } from "../../shared/geometry.ts";
import type { LoadedSession, Playback } from "./SessionView.tsx";

interface PanoResponse {
  mode: PanoramaMode;
  mosaics: PanoramicMosaic[];
  frames: { t: number; pose: Pose; gaze: [number, number] }[];
}

const MODES: { id: PanoramaMode; label: string; hint: string }[] = [
  { id: "per_step", label: "Per task step", hint: "one mosaic per step reported by the task-state model" },
  { id: "window", label: "Every 15 s", hint: "one mosaic per fixed 15-second window" },
  { id: "whole", label: "Whole session", hint: "a single mosaic of everything the wearer looked at" },
];

export function PanoramaView({ data, pb }: { data: LoadedSession; pb: Playback }) {
  const [mode, setMode] = useState<PanoramaMode>("per_step");
  const [pano, setPano] = useState<PanoResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = data.session.id;

  useEffect(() => {
    setLoading(true);
    setError(null);
    api<PanoResponse>(`/api/sessions/${id}/panoramas?mode=${mode}`)
      .then(setPano)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [id, mode]);

  const mosaics = pano?.mode === mode ? pano.mosaics : [];
  const current = mosaics.find((m) => pb.t >= m.start && pb.t < m.end) ?? mosaics[mosaics.length - 1];
  const fi = pano ? Math.min(pano.frames.length - 1, Math.max(0, Math.round(pb.t * data.video.fps))) : 0;
  const f = pano?.frames[fi];

  return (
    <div className="panorama">
      <div className="toolbar">
        <span>Panorama mode:</span>
        {MODES.map((m) => (
          <button key={m.id} className={mode === m.id ? "active" : ""} title={m.hint} onClick={() => setMode(m.id)}>{m.label}</button>
        ))}
        {loading && <span className="muted">composing mosaics…</span>}
      </div>
      {error && <div className="banner error">{error}</div>}
      {current && (
        <section className="pano-player">
          <h3>{current.label} <span className="muted small">{fmtTime(current.start)}–{fmtTime(current.end)}</span></h3>
          <div className="pano-stage">
            <img src={current.url} alt={current.label} />
            {f && (() => {
              // field of view outline: the frame border mapped onto the mosaic
              const pts: [number, number][] = [];
              const N = 12;
              for (let k = 0; k < N; k++) pts.push([(k / N) * FRAME_WIDTH, 0]);
              for (let k = 0; k < N; k++) pts.push([FRAME_WIDTH, (k / N) * FRAME_HEIGHT]);
              for (let k = N; k > 0; k--) pts.push([(k / N) * FRAME_WIDTH, FRAME_HEIGHT]);
              for (let k = N; k > 0; k--) pts.push([0, (k / N) * FRAME_HEIGHT]);
              const outline = pts.map(([u, v]) => pixelToPano(f.pose, u, v, current).map((x) => x.toFixed(1)).join(",")).join(" ");
              const g = pixelToPano(f.pose, f.gaze[0], f.gaze[1], current);
              return (
                <svg viewBox={`0 0 ${current.width} ${current.height}`} preserveAspectRatio="none">
                  <polygon points={outline} fill="none" stroke="#ffd166" strokeWidth={3} />
                  <circle cx={g[0]} cy={g[1]} r={10} fill="none" stroke="#00e5ff" strokeWidth={3} />
                </svg>
              );
            })()}
          </div>
          <PlaybackBar video={data.video} pb={pb} />
          <p className="muted small">Yellow box: the wearer's field of view at the playhead. Cyan ring: gaze.</p>
        </section>
      )}
      <section>
        <h3>Mosaics ({mosaics.length})</h3>
        <div className="gallery">
          {mosaics.map((m) => (
            <button key={m.index} className={`thumb ${m === current ? "on" : ""}`} onClick={() => { pb.setPlaying(false); pb.setT(m.start + 0.01); }}>
              <img src={m.url} alt="" />
              <span>{m.label}</span>
              <span className="muted small">{fmtTime(m.start)}–{fmtTime(m.end)}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
