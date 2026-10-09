// P11 (AI trim from r42 with r40/r41 context → r45 + r46) and P12 (manual adjustment r45_1 → r45_2).
import { useEffect, useRef, useState } from "react";
import type { Clip } from "../server/types";
import { fmt, post, type AppState } from "./api";

interface Props { state: AppState; clip: Clip; act: (fn: () => Promise<unknown>) => Promise<void> }

export default function TrimPanel({ state, clip, act }: Props) {
  const video = state.videos.find((v) => v.id === clip.videoId)!;
  const [request, setRequest] = useState(""); // r42
  const [range, setRange] = useState<[number, number]>([clip.start, clip.end]); // r45 being edited
  const ref = useRef<HTMLVideoElement>(null);
  const busy = state.busy.trim === clip.clipId;
  const dirty = range[0] !== clip.start || range[1] !== clip.end;

  // When the committed range changes (e.g. after an AI trim), reset the editor to it.
  useEffect(() => setRange([clip.start, clip.end]), [clip.start, clip.end]);

  // Preview plays only the selected range.
  const onTime = () => {
    const el = ref.current;
    if (el && el.currentTime >= range[1]) { el.pause(); el.currentTime = range[0]; }
  };
  const seek = (t: number) => { if (ref.current) ref.current.currentTime = t; };
  const D = video.duration || 1;

  return (
    <div className="panel trim">
      <h2>Clip: {video.title} <small>#{video.id} · {fmt(clip.end - clip.start)} of {fmt(video.duration)}</small></h2>
      <div className="trim-grid">
        <video ref={ref} src={`/media/videos/${video.file}#t=${clip.start}`} controls onTimeUpdate={onTime}
          onPlay={() => { if (ref.current && (ref.current.currentTime < range[0] || ref.current.currentTime >= range[1])) seek(range[0]); }} />
        <div className="trim-controls">
          <form onSubmit={(e) => {
            e.preventDefault();
            if (request.trim()) void act(() => post("/api/timeline/trim-ai", { clipId: clip.clipId, request }));
          }}>
            <label>Describe how to trim this clip</label>
            <div className="row">
              <input value={request} onChange={(e) => setRequest(e.target.value)} placeholder="e.g. keep only the part where the dog jumps" disabled={busy} />
              <button className="btn primary" disabled={busy || !request.trim()}>{busy ? "Trimming…" : "Trim with AI"}</button>
            </div>
          </form>
          {clip.trimReason && <div className="evaluation"><b>Why this segment:</b> {clip.trimReason}</div>}
          <div className="ranges">
            <label>Start {fmt(range[0])}
              <input type="range" min={0} max={D} step={0.05} value={range[0]}
                onChange={(e) => { const s = Math.min(Number(e.target.value), range[1] - 0.2); setRange([s, range[1]]); seek(s); }} />
            </label>
            <label>End {fmt(range[1])}
              <input type="range" min={0} max={D} step={0.05} value={range[1]}
                onChange={(e) => { const en = Math.max(Number(e.target.value), range[0] + 0.2); setRange([range[0], en]); seek(en); }} />
            </label>
            <div className="row">
              <button className="btn" disabled={!dirty} onClick={() => act(() => post("/api/timeline/trim", { clipId: clip.clipId, start: range[0], end: range[1] }))}>Apply trim</button>
              <button className="btn" disabled={!dirty} onClick={() => setRange([clip.start, clip.end])}>Reset</button>
            </div>
          </div>
        </div>
      </div>
      <div className="trim-frames">
        <div className="range-overlay" style={{ left: `${(range[0] / D) * 100}%`, width: `${((range[1] - range[0]) / D) * 100}%` }} />
        {video.frames.map((f) => (
          <figure key={f.file} className={f.time >= range[0] && f.time <= range[1] ? "in" : "out"} onClick={() => seek(f.time)}>
            <img src={`/media/frames/${f.file}`} alt="" />
            <figcaption><b>{f.time.toFixed(1)}s</b> {f.caption}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
