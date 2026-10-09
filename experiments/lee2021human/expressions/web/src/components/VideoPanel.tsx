// (exercise_video: artifact visual) — the uploaded video, plus a skeleton replay of both arms' motion.
import { useEffect, useRef, useState } from "react";
import type { Joint, Motion, PatientSession, VideoRef } from "../api.ts";

const BONES: [Joint, Joint][] = [
  ["head", "spine_shoulder"],
  ["spine_shoulder", "spine_base"],
  ["spine_shoulder", "shoulder_left"],
  ["shoulder_left", "elbow_left"],
  ["elbow_left", "wrist_left"],
  ["spine_shoulder", "shoulder_right"],
  ["shoulder_right", "elbow_right"],
  ["elbow_right", "wrist_right"],
];

function draw(ctx: CanvasRenderingContext2D, m: Motion, t: number, view: "front" | "side", color: string, label: string) {
  const { width: W, height: H } = ctx.canvas;
  ctx.clearRect(0, 0, W, H);
  const f = m.frames[Math.min(m.frames.length - 1, Math.floor(t * m.fps) % m.frames.length)];
  const px = (p: [number, number, number]) => {
    const hx = view === "front" ? -p[0] : p[2]; // front view: mirror so patient's right is on the left of the screen
    return [W / 2 + hx * 180, H - 20 - (p[1] - 0.6) * 180] as const;
  };
  ctx.strokeStyle = "#ddd";
  ctx.beginPath();
  ctx.moveTo(0, H - 20 - (0.95 - 0.6) * 180 + 2);
  ctx.lineTo(W, H - 20 - (0.95 - 0.6) * 180 + 2);
  ctx.stroke();
  // trail of the active wrist
  const wrist = `wrist_${m.side}` as Joint;
  ctx.strokeStyle = color + "55";
  ctx.beginPath();
  m.frames.slice(0, Math.floor(t * m.fps) % m.frames.length + 1).forEach((fr, i) => {
    const [x, y] = px(fr[wrist]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  for (const [a, b] of BONES) {
    const active = a.endsWith(m.side) || b.endsWith(m.side);
    ctx.strokeStyle = active && !a.startsWith("spine") ? color : "#8a8f98";
    const [x1, y1] = px(f[a]);
    const [x2, y2] = px(f[b]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  const [hx, hy] = px(f.head);
  ctx.fillStyle = "#8a8f98";
  ctx.beginPath();
  ctx.arc(hx, hy - 8, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.fillStyle = "#333";
  ctx.font = "12px system-ui";
  ctx.fillText(label, 8, 16);
}

function Skeleton({ motion, t, view, color, label }: { motion: Motion; t: number; view: "front" | "side"; color: string; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (ctx) draw(ctx, motion, t, view, color, label);
  }, [motion, t, view, color, label]);
  return <canvas ref={ref} width={240} height={240} className="skeleton" />;
}

export default function VideoPanel({ session, video, onUpload }: { session: PatientSession; video: VideoRef; onUpload: (f: FormData) => Promise<void> }) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [mode, setMode] = useState<"video" | "skeleton">(video.url ? "video" : "skeleton");
  const view = session.exercise === "forward_reach" ? "side" : "front";
  const dur = Math.max(session.affected_motion.frames.length / session.affected_motion.fps, session.unaffected_motion.frames.length / session.unaffected_motion.fps);

  useEffect(() => {
    if (!playing || mode !== "skeleton") return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      setT((x) => (x + (now - last) / 1000) % dur);
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, mode, dur]);

  return (
    <div className="video-panel">
      <div className="seg small">
        <button className={mode === "video" ? "on" : ""} disabled={!video.url} onClick={() => setMode("video")}>
          Video
        </button>
        <button className={mode === "skeleton" ? "on" : ""} onClick={() => setMode("skeleton")}>
          Skeleton replay
        </button>
      </div>
      {mode === "video" && video.url ? (
        <video src={video.url} controls className="video" />
      ) : (
        <>
          <div className="row gap center">
            <Skeleton motion={session.affected_motion} t={t} view={view} color="#d9822b" label={`Affected (${session.affected_motion.side})`} />
            <Skeleton motion={session.unaffected_motion} t={t} view={view} color="#4c78a8" label={`Unaffected (${session.unaffected_motion.side})`} />
          </div>
          <div className="row gap">
            <button className="small-btn" onClick={() => setPlaying((p) => !p)}>
              {playing ? "❚❚" : "▶"}
            </button>
            <input type="range" min={0} max={dur} step={0.01} value={t} onChange={(e) => (setPlaying(false), setT(Number(e.target.value)))} style={{ flex: 1 }} />
            <span className="small muted">{t.toFixed(1)} s</span>
          </div>
          <div className="small muted">{view === "side" ? "Side view" : "Front view"}, rendered from the joint data.</div>
        </>
      )}
      <form
        className="row gap small"
        onChange={async (e) => {
          const form = new FormData(e.currentTarget);
          if ((form.get("video") as File)?.size) {
            await onUpload(form);
            setMode("video");
          }
        }}
      >
        <label className="file">
          {video.url ? `Replace video (${video.filename})` : "Attach exercise video"} <input name="video" type="file" accept="video/*" />
        </label>
      </form>
    </div>
  );
}
