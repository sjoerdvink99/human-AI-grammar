// Processes 11 and 12: language-driven trimming of the selected clip, then manual adjustment of trim bounds.
import { useEffect, useRef, useState } from "react";
import type { TimelineClip, TrimResult, Video } from "../../shared/types.ts";
import { fmt } from "./util.ts";

interface Props {
  clip: TimelineClip;
  video: Video;
  busy: boolean;
  onTrimCommand: (command: string) => Promise<TrimResult | undefined>;
  onSetBounds: (start: number, end: number) => void;
  onClose: () => void;
}

export function TrimPanel({ clip, video, busy, onTrimCommand, onSetBounds, onClose }: Props) {
  const [command, setCommand] = useState(""); // trimming_command_1
  const [rationale, setRationale] = useState<string | null>(null); // trimming_rationale_1
  const [bounds, setBounds] = useState<[number, number]>([clip.start, clip.end]); // trim_bounds
  const videoRef = useRef<HTMLVideoElement>(null);
  const d = video.duration;

  useEffect(() => {
    setBounds([clip.start, clip.end]);
  }, [clip.start, clip.end, clip.clipId]);
  useEffect(() => {
    setRationale(null);
  }, [clip.clipId]);

  const seek = (t: number) => {
    if (videoRef.current) videoRef.current.currentTime = t;
  };
  const commitBounds = () => {
    if (bounds[0] !== clip.start || bounds[1] !== clip.end) onSetBounds(bounds[0], bounds[1]);
  };

  const submit = async () => {
    if (!command.trim()) return;
    const r = await onTrimCommand(command.trim());
    if (r) {
      setRationale(r.rationale);
      seek(r.start);
    }
  };

  return (
    <div className="trim">
      <div className="panel-head">
        <h2>
          Trim clip <span className="badge">{video.videoId}</span> {video.narration?.title}
        </h2>
        <div className="spacer" />
        <button className="link" onClick={onClose}>close</button>
      </div>
      <div className="trim-body">
        <video
          ref={videoRef}
          src={video.url}
          controls
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (!v.paused && v.currentTime >= bounds[1]) v.pause();
          }}
          onPlay={(e) => {
            const v = e.currentTarget;
            if (v.currentTime < bounds[0] || v.currentTime >= bounds[1]) v.currentTime = bounds[0];
          }}
        />
        <div className="trim-side">
          <form
            className="trim-form"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <input
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder='Describe the trim, e.g. "keep only the part where the dog jumps"'
            />
            <button className="btn primary" disabled={busy || !command.trim()}>Trim with AI</button>
          </form>
          {rationale && (
            <div className="rationale">
              <b>Why:</b> {rationale}
            </div>
          )}
          <div className="bounds">
            Start <b>{fmt(bounds[0])}</b> · End <b>{fmt(bounds[1])}</b> · Length <b>{fmt(bounds[1] - bounds[0])}</b>
            <button className="link" onClick={() => onSetBounds(0, d)}>reset to full clip</button>
          </div>
        </div>
      </div>
      {/* clip_frames_1 + clip_frame_captions_1 with the trim range overlaid */}
      <div className="strip">
        <div
          className="range-overlay"
          style={{ left: `${(bounds[0] / d) * 100}%`, width: `${((bounds[1] - bounds[0]) / d) * 100}%` }}
        />
        {video.frames.map((f) => (
          <div
            key={f.index}
            className={`strip-frame ${f.time >= bounds[0] && f.time <= bounds[1] ? "in" : "out"}`}
            style={{ left: `${(f.time / d) * 100}%` }}
            onClick={() => seek(f.time)}
            title={`${fmt(f.time)} — ${f.caption ?? ""}`}
          >
            <img src={f.url} alt="" />
            <span>{f.caption}</span>
          </div>
        ))}
      </div>
      <div className="sliders">
        <label>
          start
          <input
            type="range" min={0} max={d} step={0.05} value={bounds[0]}
            onChange={(e) => {
              const s = Math.min(Number(e.target.value), bounds[1] - 0.1);
              setBounds([s, bounds[1]]);
              seek(s);
            }}
            onPointerUp={commitBounds}
            onKeyUp={commitBounds}
          />
        </label>
        <label>
          end
          <input
            type="range" min={0} max={d} step={0.05} value={bounds[1]}
            onChange={(e) => {
              const en = Math.max(Number(e.target.value), bounds[0] + 0.1);
              setBounds([bounds[0], en]);
              seek(en);
            }}
            onPointerUp={commitBounds}
            onKeyUp={commitBounds}
          />
        </label>
      </div>
    </div>
  );
}
