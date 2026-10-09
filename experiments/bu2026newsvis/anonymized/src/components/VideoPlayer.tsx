// Plays r36 (the final composed video) and exports it as WebM (canvas + MediaRecorder, narration mixed in).
import { useEffect, useRef, useState } from "react";
import { svgUrl } from "../api";
import type { FinalVideo } from "../../shared/types";

const loadImage = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

export function VideoPlayer({ video }: { video: FinalVideo }) {
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [download, setDownload] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const frame = video.frames[idx];

  useEffect(() => {
    if (!playing || !frame) return;
    audio.current?.pause();
    if (frame.audioUrl) { audio.current = new Audio(frame.audioUrl); audio.current.play().catch(() => undefined); }
    const t = window.setTimeout(() => {
      if (idx + 1 < video.frames.length) setIdx(idx + 1); else setPlaying(false);
    }, frame.duration * 1000);
    return () => window.clearTimeout(t);
  }, [idx, playing, frame, video.frames.length]);
  useEffect(() => { if (!playing) audio.current?.pause(); }, [playing]);

  const exportWebm = async () => {
    setExporting("preparing…");
    setDownload(null);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.width; canvas.height = video.height;
      const ctx = canvas.getContext("2d")!;
      const images = await Promise.all(video.frames.map((f) => loadImage(svgUrl(f.svg))));
      const ac = new AudioContext();
      const dest = ac.createMediaStreamDestination();
      const buffers = await Promise.all(video.frames.map(async (f) => (f.audioUrl ? ac.decodeAudioData(await (await fetch(f.audioUrl)).arrayBuffer()) : null)));
      const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
      const rec = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus") ? "video/webm;codecs=vp9,opus" : "video/webm" });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise<void>((r) => (rec.onstop = () => r()));
      rec.start(250);
      const t0 = ac.currentTime + 0.1;
      let acc = 0;
      const starts = video.frames.map((f) => { const s = acc; acc += f.duration; return s; });
      buffers.forEach((b, i) => { if (b) { const src = ac.createBufferSource(); src.buffer = b; src.connect(dest); src.start(t0 + starts[i]); } });
      await new Promise<void>((resolve) => {
        const draw = () => {
          const t = ac.currentTime - t0;
          if (t >= acc) return resolve();
          let i = starts.findIndex((s, k) => t >= s && t < s + video.frames[k].duration);
          if (i < 0) i = 0;
          const local = t - starts[i];
          ctx.fillStyle = "#000"; ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.globalAlpha = Math.min(1, local / 0.3);
          ctx.drawImage(images[i], 0, 0, canvas.width, canvas.height);
          ctx.globalAlpha = 1;
          setExporting(`recording ${Math.max(0, t).toFixed(1)} / ${acc.toFixed(1)} s`);
          requestAnimationFrame(draw);
        };
        draw();
      });
      rec.stop();
      await done;
      await ac.close();
      setDownload(URL.createObjectURL(new Blob(chunks, { type: "video/webm" })));
    } catch (e) {
      alert(`Export failed: ${(e as Error).message}`);
    } finally {
      setExporting(null);
    }
  };

  if (!frame) return null;
  return (
    <div className="player video">
      <img key={frame.id} className="fade" src={svgUrl(frame.svg)} alt={frame.caption} />
      <div className="controls">
        <button onClick={() => { if (!playing && idx === video.frames.length - 1) setIdx(0); setPlaying(!playing); }}>{playing ? "❚❚ Pause" : "▶ Play"}</button>
        <button onClick={() => { setPlaying(false); setIdx(Math.max(0, idx - 1)); }}>⏮</button>
        <button onClick={() => { setPlaying(false); setIdx(Math.min(video.frames.length - 1, idx + 1)); }}>⏭</button>
        <span className="muted">frame {idx + 1} / {video.frames.length} · {video.total.toFixed(1)} s total</span>
        <button disabled={!!exporting} onClick={exportWebm}>{exporting ?? "Export WebM (real-time)"}</button>
        {download && <a href={download} download="data-video.webm">⬇ data-video.webm</a>}
      </div>
      <div className="timeline">
        {video.frames.map((f, i) => (
          <button key={f.id} className={`${i === idx ? "on" : ""} kind-${f.kind}`} style={{ flex: f.duration }} title={f.caption} onClick={() => { setPlaying(false); setIdx(i); }}>{f.kind === "chart" ? "📊" : "🖼"}</button>
        ))}
      </div>
    </div>
  );
}
