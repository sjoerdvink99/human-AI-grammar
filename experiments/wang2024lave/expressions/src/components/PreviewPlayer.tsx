// Process 15: preview_command → [tool_3 execute] → edited_video.
// Plays the trimmed clips in sequence; "Export" records the same playback into a WebM file.
import { useEffect, useRef, useState } from "react";
import type { Timeline, Video } from "../../shared/types.ts";
import { fmt } from "./util.ts";

interface Props {
  timeline: Timeline;
  videoById: Map<number, Video>;
  onClose: () => void;
}

export function PreviewPlayer({ timeline, videoById, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [exportUrl, setExportUrl] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioRef = useRef<{ ctx: AudioContext; dest: MediaStreamAudioDestinationNode } | null>(null);
  const clips = timeline.clips;
  const clip = clips[index];
  const video = clip ? videoById.get(clip.videoId) : undefined;

  // Load clip i and start at its trim start.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !clip || !video) return;
    const onLoaded = () => {
      v.currentTime = clip.start;
      if (playing) v.play().catch(() => {});
    };
    if (v.getAttribute("src") !== video.url) {
      v.src = video.url;
      v.addEventListener("loadedmetadata", onLoaded, { once: true });
    } else onLoaded();
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps

  // Draw to canvas (what is recorded on export).
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const v = videoRef.current, c = canvasRef.current;
      if (v && c && v.videoWidth) {
        const ctx = c.getContext("2d")!;
        const scale = Math.min(c.width / v.videoWidth, c.height / v.videoHeight);
        const w = v.videoWidth * scale, h = v.videoHeight * scale;
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(v, (c.width - w) / 2, (c.height - h) / 2, w, h);
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);

  const onTimeUpdate = () => {
    const v = videoRef.current!;
    if (clip && v.currentTime >= clip.end - 0.03) {
      if (index < clips.length - 1) setIndex(index + 1);
      else finish();
    }
  };

  const finish = () => {
    videoRef.current?.pause();
    setPlaying(false);
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };

  const playFromStart = () => {
    setPlaying(true);
    if (index === 0) {
      const v = videoRef.current!;
      v.currentTime = clips[0].start;
      v.play().catch(() => {});
    } else setIndex(0);
  };

  const exportVideo = () => {
    const c = canvasRef.current!, v = videoRef.current!;
    const stream = c.captureStream(30);
    try {
      if (!audioRef.current) {
        const ctx = new AudioContext();
        const src = ctx.createMediaElementSource(v);
        const dest = ctx.createMediaStreamDestination();
        src.connect(dest);
        src.connect(ctx.destination);
        audioRef.current = { ctx, dest };
      }
      audioRef.current.dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    } catch {
      /* video-only export if audio routing is unavailable */
    }
    const rec = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : "" });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      setRecording(false);
      if (exportUrl) URL.revokeObjectURL(exportUrl);
      setExportUrl(URL.createObjectURL(new Blob(chunks, { type: "video/webm" })));
    };
    recorderRef.current = rec;
    rec.start();
    setRecording(true);
    playFromStart();
  };

  const total = clips.reduce((s, c) => s + (c.end - c.start), 0);
  const elapsed = clips.slice(0, index).reduce((s, c) => s + (c.end - c.start), 0);

  return (
    <div className="preview">
      <div className="panel-head">
        <h2>Preview</h2>
        <span className="muted">
          clip {index + 1}/{clips.length} · {fmt(elapsed)} / {fmt(total)}
        </span>
        <div className="spacer" />
        <button className="btn primary" onClick={playFromStart} disabled={recording}>▶ Play from start</button>
        <button className="btn" onClick={() => (playing ? finish() : (setPlaying(true), videoRef.current?.play()))} disabled={recording}>
          {playing ? "❚❚ Pause" : "▶ Resume"}
        </button>
        <button className="btn" onClick={exportVideo} disabled={recording}>{recording ? "● Recording…" : "Export WebM"}</button>
        {exportUrl && (
          <a className="btn" href={exportUrl} download="edited_video.webm">Download</a>
        )}
        <button className="link" onClick={onClose}>close</button>
      </div>
      <video ref={videoRef} className="hidden-video" crossOrigin="anonymous" playsInline onTimeUpdate={onTimeUpdate} onError={() => (index < clips.length - 1 ? setIndex(index + 1) : finish())} onEnded={() => (index < clips.length - 1 ? setIndex(index + 1) : finish())} />
      <canvas ref={canvasRef} width={960} height={540} className="preview-canvas" />
    </div>
  );
}
