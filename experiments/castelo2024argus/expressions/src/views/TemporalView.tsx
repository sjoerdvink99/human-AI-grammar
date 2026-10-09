// Process 4: video + model_timeline -> [human select] timestamp -> [tool select] frame + predictions
//            -> [human specify] confidence_threshold -> [tool select] visible_predictions
//            -> [tool translate] temporal_inspection
import { useEffect, useState } from "react";
import { api, fmtTime } from "../api.ts";
import { FrameOverlay } from "../components/FrameOverlay.tsx";
import { ModelTimeline } from "../components/ModelTimeline.tsx";
import { ActionsPanel, ObjectsPanel, TaskStatePanel } from "../components/PredictionPanels.tsx";
import { VideoPlayer } from "../components/VideoPlayer.tsx";
import { filterPredictions } from "../../shared/tools.ts";
import type { PerceptionEntry } from "../../shared/types.ts";
import type { LoadedSession, Playback } from "./SessionView.tsx";

interface AtResult {
  frameIndex: number;
  t: number;
  frameUrl: string;
  gaze: [number, number];
  predictions: PerceptionEntry | null;
}

export function TemporalView({ data, pb }: { data: LoadedSession; pb: Playback }) {
  const [at, setAt] = useState<AtResult | null>(null);
  const [threshold, setThreshold] = useState(0.5);
  const [showAnalysed, setShowAnalysed] = useState(true);
  const s = data.session;

  // [tool select] frame + predictions at the selected timestamp (latest request wins)
  useEffect(() => {
    let cancelled = false;
    const h = setTimeout(() => {
      api<AtResult>(`/api/sessions/${s.id}/at?t=${pb.t.toFixed(3)}`).then((r) => !cancelled && setAt(r));
    }, pb.playing ? 150 : 30);
    return () => { cancelled = true; clearTimeout(h); };
  }, [pb.t, pb.playing, s.id]);

  // [tool select] visible_predictions
  const visible = filterPredictions(at?.predictions ?? null, threshold);
  const hidden = at?.predictions ? at.predictions.objects.length + at.predictions.actions.length - (visible!.objects.length + visible!.actions.length) : 0;

  return (
    <div className="temporal">
      <div className="temporal-top">
        <section>
          <h3>Video</h3>
          <VideoPlayer video={data.video} pb={pb} />
        </section>
        <section className="inspection">
          <div className="section-head">
            <h3>Temporal inspection {at && <span className="muted">frame {at.frameIndex} · {fmtTime(at.t)}</span>}</h3>
            <label className="small"><input type="checkbox" checked={showAnalysed} onChange={(e) => setShowAnalysed(e.target.checked)} /> draw on analysed frame</label>
            <label className="threshold">
              Confidence ≥ <strong>{Math.round(threshold * 100)}%</strong>
              <input type="range" min={0} max={1} step={0.05} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
            </label>
          </div>
          {at ? (
            <>
              <FrameOverlay
                src={showAnalysed && at.predictions ? `/api/sessions/${s.id}/frames/${at.predictions.frameSeq}.png` : at.frameUrl}
                objects={visible?.objects}
                gaze={showAnalysed && at.predictions ? undefined : at.gaze}
                dimmed={!showAnalysed && !!at.predictions && at.t - at.predictions.t > 1}
                caption={at.predictions ? `predictions from frame ${at.predictions.frameSeq} (${fmtTime(at.predictions.t)})${hidden ? ` · ${hidden} below threshold hidden` : ""}` : "no prediction before this time"}
              />
              <div className="inspection-panels">
                <TaskStatePanel task={s.taskDescription} state={visible?.taskState ?? null} />
                <ActionsPanel actions={visible?.actions ?? []} />
                <ObjectsPanel objects={visible?.objects ?? []} />
              </div>
            </>
          ) : (
            <div className="frame placeholder">Select a time on the timeline.</div>
          )}
        </section>
      </div>
      <section>
        <h3>Model timeline <span className="muted small">click or drag to select a time</span></h3>
        <ModelTimeline tracks={data.timeline} duration={data.video.duration} t={pb.t} onSelect={(x) => { pb.setPlaying(false); pb.setT(x); }} />
      </section>
    </div>
  );
}
