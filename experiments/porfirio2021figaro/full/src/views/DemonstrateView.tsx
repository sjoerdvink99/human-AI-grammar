// Process 2 — Demonstrate Scenes.
// [human specify] figurines + joysticks + speech → [tool_2 extract] → [tool_1 assign] → [tool_3 translate]
// → [model assign]~ → [tool_1 compose] → scene_recordings_1.
import { useEffect, useRef, useState } from "react";
import type {
  Figurine, FigurineMotion, JoystickSignal, Layout, ProjectedLayout, SceneCapture, SceneRecording, SpeechCategory, SpeechLabel, TrackedPose, Utterance,
} from "../../shared/types.ts";
import { Tabletop, type TabletopHandle } from "../components/Tabletop.tsx";
import { Joystick } from "../components/Joystick.tsx";
import { SpeakControls } from "../components/SpeakControls.tsx";
import { SceneTable } from "../components/SceneTable.tsx";
import { appendIfMoved, trackFigurines } from "../tools/vision.ts";
import { recognizeGestures } from "../tools/gestures.ts";
import { transcribe } from "../tools/speech.ts";
import { composeScene, selectUndefinedUtterances } from "../tools/recording.ts";
import { classifySpeech } from "../api.ts";
import type { Pose } from "../tools/markers.ts";

interface Props {
  layout: Layout;
  projected: ProjectedLayout | null;
  categories: SpeechCategory[];
  scenes: SceneRecording[];
  audio: Map<string, string>;
  onRecorded: (scene: SceneRecording, capture: SceneCapture) => void;
  onDelete: (id: string) => void;
  goResolve: () => void;
}

type StepStatus = "pending" | "running" | "done" | "error";
const STEPS = [
  ["tool_2 extract", "track figurines in camera frames"],
  ["tool_1 assign", "recognise gestures from controller input"],
  ["tool_3 translate", "transcribe utterances"],
  ["model assign", "classify speech intent"],
  ["tool_1 compose", "assemble scene recording"],
] as const;

let savedPoses: Record<Figurine, Pose> | null = null;

export function DemonstrateView({ layout, projected, categories, scenes, audio, onRecorded, onDelete, goResolve }: Props) {
  const [poses, setPoses] = useState<Record<Figurine, Pose>>(
    () => savedPoses ?? { human: { x: layout.width * 0.2, y: layout.height * 0.5, theta: 0 }, robot: { x: layout.width * 0.8, y: layout.height * 0.5, theta: Math.PI } },
  );
  savedPoses = poses;
  const [name, setName] = useState(`Scene ${scenes.length + 1}`);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [status, setStatus] = useState<StepStatus[] | null>(null);
  const [stepNote, setStepNote] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selectedScene, setSelectedScene] = useState<string | null>(scenes[scenes.length - 1]?.id ?? null);
  const [liveUtterances, setLiveUtterances] = useState<Utterance[]>([]);
  const [signalCount, setSignalCount] = useState(0);

  const table = useRef<TabletopHandle>(null);
  const t0 = useRef(0);
  const buf = useRef({ figurineMotions: [] as FigurineMotion[], joystickSignals: [] as JoystickSignal[], trackedMotions: [] as TrackedPose[], utterances: [] as Utterance[] });
  const resumeRef = useRef<((skip: boolean) => void) | null>(null);
  const now = () => Math.round(performance.now() - t0.current);

  // [tool_2 extract]: sample the camera at 10 Hz while recording.
  useEffect(() => {
    if (!recording) return;
    const iv = setInterval(() => {
      const c = table.current?.canvas;
      if (!c) return;
      const ctx = c.getContext("2d", { willReadFrequently: true })!;
      const frame = ctx.getImageData(0, 0, c.width, c.height);
      appendIfMoved(buf.current.trackedMotions, trackFigurines(frame, now()));
      setElapsed(now());
    }, 100);
    return () => clearInterval(iv);
  }, [recording]);

  if (!projected) return <div className="view"><p className="empty">Draw the environment and project it onto the tabletop first (step 1).</p></div>;

  const start = () => {
    t0.current = performance.now();
    buf.current = { figurineMotions: [], joystickSignals: [], trackedMotions: [], utterances: [] };
    setLiveUtterances([]);
    setSignalCount(0);
    setStatus(null);
    setError(null);
    setRecording(true);
  };

  const stop = async () => {
    setRecording(false);
    const durationMs = now();
    const sceneId = crypto.randomUUID().slice(0, 8);
    const b = buf.current;
    const st: StepStatus[] = STEPS.map(() => "pending");
    const notes: string[] = STEPS.map(() => "");
    const set = (i: number, s: StepStatus, note = "") => { st[i] = s; notes[i] = note; setStatus([...st]); setStepNote([...notes]); };

    // tool_2 extract (ran live)
    set(0, "done", `${b.trackedMotions.length} poses`);
    // tool_1 assign
    set(1, "running");
    const gestureLabels = recognizeGestures(b.joystickSignals);
    set(1, "done", gestureLabels.map((g) => `${g.figurine}:${g.gesture}`).join(", ") || "none");
    // tool_3 translate
    set(2, "running");
    const transcripts = await transcribe(b.utterances);
    set(2, "done", `${transcripts.length} transcript(s)`);
    // model assign ~
    let speechLabels: SpeechLabel[] = [];
    for (;;) {
      set(3, "running", "asking the intent classifier…");
      try {
        speechLabels = await classifySpeech(transcripts, categories);
        set(3, "done", `${selectUndefinedUtterances(speechLabels).length} flagged for review`);
        break;
      } catch (e: any) {
        setError(String(e.message ?? e));
        set(3, "error", "classification failed");
        const skip = await new Promise<boolean>((res) => (resumeRef.current = res));
        setError(null);
        if (skip) {
          speechLabels = transcripts.map((t) => ({ utteranceId: t.utteranceId, category: "unknown", confidence: 0, needsReview: true, source: "model", rationale: "classifier unavailable" }));
          set(3, "done", "skipped — all utterances flagged for review");
          break;
        }
      }
    }
    // tool_1 compose
    set(4, "running");
    const scene = composeScene({ sceneId, name: name.trim() || `Scene ${scenes.length + 1}`, durationMs, layout, trackedMotions: b.trackedMotions, gestureLabels, transcripts, speechLabels });
    set(4, "done", `${scene.rows.length} rows`);
    onRecorded(scene, { sceneId, ...b, gestureLabels, transcripts, speechLabels });
    setSelectedScene(sceneId);
    setName(`Scene ${scenes.length + 2}`);
  };

  const onPose = (who: Figurine, p: Pose) => {
    setPoses((old) => ({ ...old, [who]: p }));
    if (recording) buf.current.figurineMotions.push({ t: now(), figurine: who, ...p });
  };
  const onSignal = (s: Omit<JoystickSignal, "t">) => {
    if (!recording) return;
    buf.current.joystickSignals.push({ t: now(), ...s });
    setSignalCount(buf.current.joystickSignals.length);
  };
  const onUtterance = (u: Utterance) => {
    if (!recording) return;
    buf.current.utterances.push(u);
    setLiveUtterances([...buf.current.utterances]);
  };

  const shown = scenes.find((s) => s.id === selectedScene);
  const busy = status?.some((s) => s === "running" || s === "error");

  return (
    <div className="view two-col wide-left">
      <section>
        <h2>2 · Demonstrate a scene <span className="sub">tabletop</span></h2>
        <div className="toolbar">
          <input value={name} onChange={(e) => setName(e.target.value)} disabled={recording} placeholder="scene name" />
          {!recording ? (
            <button className="primary rec" onClick={start} disabled={busy}>● Record scene</button>
          ) : (
            <button className="primary stop" onClick={stop}>■ Stop ({(elapsed / 1000).toFixed(1)} s)</button>
          )}
          <span className="hint">Drag figurines to move them, scroll over one to turn it.</span>
        </div>
        <div className={`tabletop-frame ${recording ? "recording" : ""}`}>
          <Tabletop ref={table} projected={projected} poses={poses} movable={["human", "robot"]} onPose={onPose} />
        </div>
        <div className="controllers">
          <Joystick figurine="human" onSignal={onSignal} />
          <Joystick figurine="robot" onSignal={onSignal} />
        </div>
        <SpeakControls speakers={["human", "robot"]} disabled={!recording} now={now} onUtterance={onUtterance} />
        {recording && (
          <div className="live">
            <span>controller signals: {signalCount}</span>
            <span>utterances: {liveUtterances.length}</span>
            {liveUtterances.map((u) => <span key={u.id} className={`chip ${u.speaker}`}>{u.speaker}: {u.typed ? `“${u.liveText}”` : "🎙 audio"}</span>)}
          </div>
        )}
      </section>
      <aside>
        {status && (
          <div className="pipeline">
            <h3>Processing scene</h3>
            <ol>
              {STEPS.map(([op, what], i) => (
                <li key={op} className={status[i]}>
                  <code>[{op}]</code> {what} <span className="note">{stepNote[i]}</span>
                </li>
              ))}
            </ol>
            {error && (
              <div className="error">
                {error}
                <div className="row">
                  <button onClick={() => resumeRef.current?.(false)}>Retry</button>
                  <button onClick={() => resumeRef.current?.(true)}>Skip — review all speech by hand</button>
                </div>
              </div>
            )}
          </div>
        )}
        <h3>Recorded scenes</h3>
        {scenes.length === 0 && <p className="hint">No scenes yet. Press record, act out the interaction, then stop.</p>}
        <ul className="scenes">
          {scenes.map((s) => (
            <li key={s.id} className={s.id === selectedScene ? "sel" : ""} onClick={() => setSelectedScene(s.id)}>
              <span>{s.name}</span>
              <span className="hint">{(s.durationMs / 1000).toFixed(1)} s · {s.rows.length} rows · v{s.version}</span>
              <button className="ghost" onClick={(e) => { e.stopPropagation(); if (confirm(`Delete ${s.name}?`)) onDelete(s.id); }}>✕</button>
            </li>
          ))}
        </ul>
        {shown && <SceneTable scene={shown} audio={audio} />}
        {scenes.length > 0 && <button onClick={goResolve}>Review speech →</button>}
      </aside>
    </div>
  );
}
