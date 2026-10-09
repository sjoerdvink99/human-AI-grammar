// video: the recorded frame sequence played back as a video.
import type { Playback, VideoManifest } from "../views/SessionView.tsx";
import { fmtTime } from "../api.ts";
import { FRAME_HEIGHT, FRAME_WIDTH } from "../../shared/types.ts";

export function frameAt(video: VideoManifest, t: number) {
  const i = Math.min(video.frames.length - 1, Math.max(0, Math.round(t * video.fps)));
  return video.frames[i];
}

export function PlaybackBar({ video, pb }: { video: VideoManifest; pb: Playback }) {
  return (
    <div className="playbar">
      <button onClick={() => pb.setPlaying(!pb.playing)}>{pb.playing ? "❚❚" : "▶"}</button>
      <input type="range" min={0} max={video.duration} step={0.05} value={pb.t} onChange={(e) => pb.setT(Number(e.target.value))} />
      <span className="mono">{fmtTime(pb.t)} / {fmtTime(video.duration)}</span>
    </div>
  );
}

export function VideoPlayer({ video, pb, showGaze = true }: { video: VideoManifest; pb: Playback; showGaze?: boolean }) {
  const f = frameAt(video, pb.t);
  return (
    <div className="video">
      <div className="frame">
        {f && <img src={f.url} width={FRAME_WIDTH} height={FRAME_HEIGHT} alt="" draggable={false} />}
        {f && showGaze && (
          <svg viewBox={`0 0 ${FRAME_WIDTH} ${FRAME_HEIGHT}`}>
            <circle cx={f.gaze[0]} cy={f.gaze[1]} r={9} fill="none" stroke="#00e5ff" strokeWidth={2} />
          </svg>
        )}
      </div>
      <PlaybackBar video={video} pb={pb} />
    </div>
  );
}
