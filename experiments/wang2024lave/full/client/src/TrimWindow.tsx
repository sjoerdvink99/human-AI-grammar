import { useEffect, useRef, useState } from 'react';
import { api, AppState, fmt, frameUrl } from './api';

interface Props {
  state: AppState;
  /** selected_clip_id_1 */
  videoId: number;
  onClose: () => void;
  setState: (s: AppState) => void;
  onError: (e: unknown) => void;
}

/** Processes 11 (Trim Clip with Language) and 12 (Manually Trim or Refine Clip). */
export default function TrimWindow({ state, videoId, onClose, setState, onError }: Props) {
  const video = state.videos.find((v) => v.id === videoId);
  const clip = state.timeline.clips.find((c) => c.videoId === videoId);
  const [command, setCommand] = useState(''); // trimming_command_1
  const [busy, setBusy] = useState(false);
  const [rationale, setRationale] = useState<string | null>(null); // trimming_rationale_1
  const [pendingStart, setPendingStart] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const player = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  // Keep the player inside the kept segment.
  useEffect(() => {
    const p = player.current;
    if (!p || !clip) return;
    p.currentTime = clip.startFrame;
    const onTime = () => {
      if (p.currentTime >= clip.endFrame + 1) {
        p.pause();
        p.currentTime = clip.startFrame;
      }
    };
    p.addEventListener('timeupdate', onTime);
    return () => p.removeEventListener('timeupdate', onTime);
  }, [clip?.startFrame, clip?.endFrame]);

  if (!video || !clip) {
    return (
      <div className="modal-backdrop" onClick={onClose}>
        <div className="modal">This clip is no longer on the timeline.</div>
      </div>
    );
  }

  /** trim_bounds as shown: pending manual selection takes precedence. */
  const [lo, hi] =
    pendingStart !== null
      ? [Math.min(pendingStart, hover ?? pendingStart), Math.max(pendingStart, hover ?? pendingStart)]
      : [clip.startFrame, clip.endFrame];

  const applyTrim = async (startFrame: number, endFrame: number) => {
    try {
      setState(await api.post('/api/timeline/trim', { videoId, startFrame, endFrame }));
    } catch (e) {
      onError(e);
    }
  };

  /** Process 12: click the first and then the last frame to keep. */
  const clickFrame = (f: number) => {
    if (pendingStart === null) {
      setPendingStart(f);
    } else {
      const [s, e] = [Math.min(pendingStart, f), Math.max(pendingStart, f)];
      setPendingStart(null);
      applyTrim(s, e);
    }
  };

  /** Process 11: language-based trimming. */
  const trimWithLanguage = async () => {
    if (!command.trim() || busy) return;
    setBusy(true);
    setRationale(null);
    try {
      const r = await api.post<{ startFrame: number; endFrame: number; rationale: string; state: AppState }>(
        '/api/trim/language',
        { videoId, command },
      );
      setState(r.state);
      setRationale(r.rationale || '(no rationale given)');
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal trim">
        <div className="panel-head">
          <h2>Trim: {video.title}</h2>
          <span className="muted">
            keeping {fmt(clip.startFrame)}–{fmt(Math.min(clip.endFrame + 1, video.duration))} of {fmt(video.duration)}
          </span>
          <div className="spacer" />
          <button onClick={() => applyTrim(0, video.frameCount - 1)}>Reset</button>
          <button onClick={onClose}>Done</button>
        </div>

        <div className="trim-top">
          <video ref={player} src={`/media/footage/${video.file}`} controls preload="metadata" />
          <div className="trim-lang">
            <label>Tell the assistant how to trim this clip</label>
            <textarea
              value={command}
              placeholder="e.g. “keep only the part where the dog jumps into the water”"
              onChange={(e) => setCommand(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), trimWithLanguage())}
              disabled={busy}
            />
            <button className="primary" onClick={trimWithLanguage} disabled={!command.trim() || busy}>
              {busy ? (
                <>
                  <span className="spinner" /> Trimming…
                </>
              ) : (
                'Trim'
              )}
            </button>
            {rationale && (
              <div className="rationale">
                <span className="tag">Rationale</span> {rationale}
                <div className="muted small">
                  Kept frames {clip.startFrame}–{clip.endFrame}. To adjust, click frames below.
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="muted small frames-hint">
          {pendingStart === null
            ? 'Click the first frame to keep, then the last one. Hover a frame to see its caption.'
            : `Start at ${fmt(pendingStart)}. Now click the last frame to keep.`}
        </div>
        <div className="frames" onMouseLeave={() => setHover(null)}>
          {Array.from({ length: video.frameCount }, (_, f) => (
            <div
              key={f}
              className={`frame ${f < lo || f > hi ? 'excluded' : ''} ${f === lo || f === hi ? 'bound' : ''}`}
              onClick={() => clickFrame(f)}
              onMouseEnter={() => setHover(f)}
              title={video.frameCaptions[f]}
            >
              <img src={frameUrl(video.id, f)} alt="" loading="lazy" />
              <span className="ts">
                {f} · {fmt(f)}
              </span>
            </div>
          ))}
        </div>
        <div className="caption-bar">
          {hover !== null ? (
            <>
              <b>Frame {hover}</b> ({fmt(hover)}): {video.frameCaptions[hover]}
            </>
          ) : (
            <span className="muted">Hover a frame to read its caption.</span>
          )}
        </div>
      </div>
    </div>
  );
}
