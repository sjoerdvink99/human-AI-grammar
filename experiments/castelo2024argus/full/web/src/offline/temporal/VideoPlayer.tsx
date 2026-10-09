/**
 * video_1 (raw camera) and panoramic_player_1 (process 5). The Raw/Panoramic toggle is
 * panorama_mode_1 ([human specify]).
 */
import { useEffect, useRef, useState } from "react";
import type { InferenceResult, SensorSample, Session } from "../../../../shared/types.ts";
import { FrameOverlay, fmtT, gazePixel } from "../../common.tsx";
import { frameUrl } from "../sessionUtils.ts";
import { MOSAIC, composeMosaic } from "./panorama.ts";

export type PanoramaMode = "raw" | "panoramic";

export function VideoPlayer({
  session,
  frame,
  visible,
  timestamp,
  setTimestamp,
  threshold,
}: {
  session: Session;
  frame: SensorSample | null;
  visible: InferenceResult | null;
  timestamp: number;
  setTimestamp: (t: number) => void;
  threshold: number;
}) {
  const [mode, setMode] = useState<PanoramaMode>("raw");
  const [playing, setPlaying] = useState(false);
  const tEnd = session.samples[session.samples.length - 1]?.t ?? 0;
  const tsRef = useRef(timestamp);
  tsRef.current = timestamp;

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = 0;
    const loop = (now: number) => {
      const next = tsRef.current + (now - last);
      last = now;
      if (next >= tEnd) {
        setTimestamp(tEnd);
        setPlaying(false);
        return;
      }
      setTimestamp(next);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, tEnd, setTimestamp]);

  // panoramic_player_1: [tool translate] of the mosaic for the current timestamp
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [mosaicBusy, setMosaicBusy] = useState(false);
  useEffect(() => {
    if (mode !== "panoramic") return;
    let cancelled = false;
    setMosaicBusy(true);
    composeMosaic(session, timestamp, threshold).then((m) => {
      if (cancelled || !canvasRef.current) return;
      const g = canvasRef.current.getContext("2d")!;
      g.drawImage(m, 0, 0);
      setMosaicBusy(false);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, session, timestamp, threshold]);

  const stale = frame && visible ? frame.t - visible.t : null;

  return (
    <div className="video-player">
      <div className="vp-head">
        <div className="toggle">
          <button className={mode === "raw" ? "on" : ""} onClick={() => setMode("raw")}>
            Raw camera
          </button>
          <button className={mode === "panoramic" ? "on" : ""} onClick={() => setMode("panoramic")}>
            Panoramic mosaic
          </button>
        </div>
        <span className="muted">
          {mode === "panoramic" ? `frames within ±${MOSAIC.windowMs / 1000}s placed by head rotation${mosaicBusy ? " · composing…" : ""}` : stale !== null ? `detections from model cycle ${(stale / 1000).toFixed(1)}s earlier` : ""}
        </span>
      </div>
      {mode === "raw" ? (
        <div className="frame">
          {frame && <img src={frameUrl(session.meta.id, frame.frameId)} alt="frame" />}
          {frame && <FrameOverlay objects={visible?.objects ?? []} gaze={gazePixel(frame)} objectOrder={session.task.objects} />}
        </div>
      ) : (
        <div className="frame pano">
          <canvas ref={canvasRef} width={MOSAIC.width} height={MOSAIC.height} />
        </div>
      )}
      <div className="transport">
        <button onClick={() => (timestamp >= tEnd ? (setTimestamp(0), setPlaying(true)) : setPlaying((p) => !p))}>{playing ? "❚❚" : "▶"}</button>
        <input type="range" min={0} max={tEnd} step={100} value={timestamp} onChange={(e) => setTimestamp(Number(e.target.value))} />
        <span className="time">
          {fmtT(timestamp)} / {fmtT(tEnd)}
        </span>
      </div>
    </div>
  );
}
