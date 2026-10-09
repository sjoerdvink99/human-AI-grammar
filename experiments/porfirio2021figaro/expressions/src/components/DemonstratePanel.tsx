import { useEffect, useRef, useState } from 'react';
import type {
  Figurine,
  FigurineSample,
  GestureLabel,
  JoystickSample,
  Layout,
  Point,
  SceneRecording,
  SpeechLabelEntry,
  TrackedMotion,
  Transcript,
  Utterance,
} from '../types';
import { Tabletop, PathLine } from './Tabletop';
import { Joystick } from './Joystick';
import { trackMotions } from '../pipeline/tracker';
import { assignGestures } from '../pipeline/gestures';
import { SpeechTranscriber, transcribeUtterances } from '../pipeline/speech';
import { requestSpeechLabels } from '../pipeline/speechLabels';
import { composeScene } from '../pipeline/compose';
import { uid } from '../pipeline/geometry';
import { SceneTable } from './SceneTable';

type StepState = 'idle' | 'running' | 'done' | 'error';
const STEPS = [
  ['extract', 'tool_2 extract — track figurine motions'],
  ['gestures', 'tool_1 assign — joystick → gesture labels'],
  ['transcribe', 'tool_3 translate — speech → transcripts'],
  ['labels', 'model assign — label speech (Claude)'],
  ['compose', 'tool_1 compose — scene recording'],
] as const;
type StepId = (typeof STEPS)[number][0];

interface ActiveClip {
  id: string;
  speaker: Figurine;
  tStart: number;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  transcriber: SpeechTranscriber;
}

function stickGesture(x: number, y: number): string | undefined {
  if (Math.hypot(x, y) < 0.5) return undefined;
  if (Math.abs(x) >= Math.abs(y)) return x < 0 ? 'point_left' : 'point_right';
  return y > 0 ? 'nod' : 'bow';
}

/** Process 2: [human specify] the scene, then the tool and model steps run in order. */
export function DemonstratePanel({
  layout,
  projected,
  sceneCount,
  onRecorded,
}: {
  layout: Layout;
  projected: string;
  sceneCount: number;
  onRecorded: (r: SceneRecording) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [name, setName] = useState(`Scene ${sceneCount + 1}`);
  const [pos, setPos] = useState<Record<Figurine, Point>>(layout.start);
  const [trails, setTrails] = useState<Record<Figurine, Point[]>>({ human: [], robot: [] });
  const [stick, setStick] = useState({ x: 0, y: 0 });
  const [clips, setClipsState] = useState<Utterance[]>([]);
  const clipsRef = useRef<Utterance[]>([]); // utterances_1
  const setClips = (fn: Utterance[] | ((c: Utterance[]) => Utterance[])) => {
    clipsRef.current = typeof fn === 'function' ? fn(clipsRef.current) : fn;
    setClipsState(clipsRef.current);
  };
  const [active, setActive] = useState<ActiveClip | null>(null);
  const [steps, setSteps] = useState<Record<StepId, StepState>>(idleSteps());
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<SceneRecording | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const t0 = useRef(0);
  const samples = useRef<FigurineSample[]>([]); // figurine_motions_1
  const joy = useRef<JoystickSample[]>([]); // joystick_signals_1
  const stickRef = useRef({ x: 0, y: 0 });
  const micFailed = useRef(false);
  const pending = useRef<{
    trackedMotions: TrackedMotion[];
    gestureLabels: GestureLabel[];
    transcripts: Transcript[];
    utterances: Utterance[];
    durationMs: number;
  } | null>(null);
  const recognizerOk = SpeechTranscriber.supported();
  const [needsTyping, setNeedsTyping] = useState(!recognizerOk);

  useEffect(() => setName(`Scene ${sceneCount + 1}`), [sceneCount]);
  useEffect(() => {
    if (!recording) setPos(layout.start);
  }, [layout.start, recording]);

  // sample the joystick while recording
  useEffect(() => {
    if (!recording) return;
    let wasActive = false;
    const iv = setInterval(() => {
      const t = Date.now() - t0.current;
      setElapsed(t);
      const { x, y } = stickRef.current;
      const on = x !== 0 || y !== 0;
      if (on || wasActive) joy.current.push({ t, x, y });
      wasActive = on;
    }, 40);
    return () => clearInterval(iv);
  }, [recording]);

  const now = () => Date.now() - t0.current;

  const start = () => {
    samples.current = [];
    joy.current = [];
    setClips([]);
    setTrails({ human: [], robot: [] });
    setPos(layout.start);
    setSteps(idleSteps());
    setError(null);
    setLast(null);
    t0.current = Date.now();
    // initial positions so the tracker knows where figurines stand
    for (const f of ['human', 'robot'] as Figurine[])
      samples.current.push({ figurine: f, t: 0, ...layout.start[f], down: false });
    setRecording(true);
  };

  const beginClip = async (speaker: Figurine) => {
    if (active) await endClip();
    const clip: ActiveClip = {
      id: uid('utt'),
      speaker,
      tStart: now(),
      recorder: null,
      chunks: [],
      transcriber: new SpeechTranscriber(),
    };
    try {
      if (needsTyping) throw new Error('typing mode');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => e.data.size && clip.chunks.push(e.data);
      rec.start();
      clip.recorder = rec;
    } catch (e) {
      if (!needsTyping) {
        micFailed.current = true;
        setNeedsTyping(true);
      }
    }
    if (recognizerOk && clip.recorder) clip.transcriber.start();
    setActive(clip);
    setClips((c) => [...c, { id: clip.id, speaker, tStart: clip.tStart, tEnd: clip.tStart, recognized: '' }]);
  };

  const endClip = async (): Promise<void> => {
    const clip = active;
    if (!clip) return;
    setActive(null);
    const tEnd = now();
    let audioUrl: string | undefined;
    if (clip.recorder) {
      const rec = clip.recorder;
      await new Promise<void>((resolve) => {
        rec.onstop = () => resolve();
        rec.stop();
      });
      rec.stream.getTracks().forEach((t) => t.stop());
      if (clip.chunks.length) audioUrl = URL.createObjectURL(new Blob(clip.chunks, { type: rec.mimeType }));
    }
    const heard = await clip.transcriber.stop();
    setClips((cs) =>
      cs.map((c) => (c.id === clip.id ? { ...c, tEnd, audioUrl, recognized: heard || c.recognized } : c)),
    );
  };

  const stop = async () => {
    await endClip();
    const durationMs = now();
    setRecording(false);
    await runPipeline(clipsRef.current, durationMs);
  };

  const setStep = (id: StepId, s: StepState) => setSteps((x) => ({ ...x, [id]: s }));

  async function runPipeline(utterances: Utterance[], durationMs: number) {
    setStep('extract', 'running');
    const trackedMotions = trackMotions(samples.current, layout);
    setStep('extract', 'done');
    setStep('gestures', 'running');
    const gestureLabels = assignGestures(joy.current);
    setStep('gestures', 'done');
    setStep('transcribe', 'running');
    const transcripts = transcribeUtterances(utterances);
    setStep('transcribe', 'done');
    pending.current = { trackedMotions, gestureLabels, transcripts, utterances, durationMs };
    await runLabels();
  }

  async function runLabels(fallback = false) {
    const p = pending.current;
    if (!p) return;
    setError(null);
    setStep('labels', 'running');
    let speechLabels: SpeechLabelEntry[];
    if (fallback) {
      speechLabels = p.transcripts.map((t) => ({ utteranceId: t.utteranceId, label: 'undefined' }));
    } else {
      try {
        speechLabels = await requestSpeechLabels(p.transcripts);
      } catch (e) {
        setStep('labels', 'error');
        setError((e as Error).message);
        return;
      }
    }
    setStep('labels', 'done');
    setStep('compose', 'running');
    const rec = composeScene({ name: name.trim() || `Scene ${sceneCount + 1}`, ...p, speechLabels });
    setStep('compose', 'done');
    pending.current = null;
    setLast(rec);
    onRecorded(rec);
  }

  const onFigurineMove = (fig: Figurine, p: Point, down: boolean) => {
    if (!recording) return;
    samples.current.push({ figurine: fig, t: now(), x: p.x, y: p.y, down });
    setPos((x) => ({ ...x, [fig]: p }));
    if (down) setTrails((tr) => ({ ...tr, [fig]: [...tr[fig], p] }));
  };

  const processing = Object.values(steps).some((s) => s === 'running') || !!pending.current;
  const g = stickGesture(stick.x, stick.y);
  const speakingAs = active?.speaker;

  return (
    <div className="split">
      <div className="table-col">
        <Tabletop
          layout={layout}
          projected={projected}
          draggable={recording}
          onFigurineMove={onFigurineMove}
          figurines={{
            human: { p: pos.human, badge: speakingAs === 'human' ? '🎙 speaking' : undefined },
            robot: { p: pos.robot, badge: speakingAs === 'robot' ? '🎙 speaking' : g },
          }}
          className={recording ? 'recording' : ''}
        >
          <PathLine points={trails.human} cls="trail human" />
          <PathLine points={trails.robot} cls="trail robot" />
        </Tabletop>
        <p className="hint">
          {recording
            ? 'Act the scene out: drag H and R between regions, use the joystick for robot gestures, and press a speak button while you talk for either figurine.'
            : 'Press Start scene, then act out one way the interaction can go. Record several scenes to show alternatives.'}
        </p>
      </div>
      <aside className="side">
        <h3>Demonstrate</h3>
        <div className="row">
          <input className="grow" value={name} onChange={(e) => setName(e.target.value)} disabled={recording} />
          {!recording ? (
            <button className="primary" onClick={start} disabled={processing}>
              ● Start scene
            </button>
          ) : (
            <button className="danger" onClick={stop}>
              ■ Stop scene {(elapsed / 1000).toFixed(0)}s
            </button>
          )}
        </div>

        <div className="controls">
          <Joystick
            enabled={recording}
            onChange={(x, y) => {
              stickRef.current = { x, y };
              setStick({ x, y });
            }}
          />
          <div className="speak">
            {(['human', 'robot'] as Figurine[]).map((f) => (
              <button
                key={f}
                className={`speak-btn ${speakingAs === f ? 'live' : ''}`}
                disabled={!recording}
                onClick={() => (speakingAs === f ? endClip() : beginClip(f))}
              >
                {speakingAs === f ? `■ Done speaking (${f})` : `🎙 Speak as ${f}`}
              </button>
            ))}
            {!recognizerOk && <small className="warn">This browser has no speech recognizer: type what was said.</small>}
            {recognizerOk && (
              <label className="hint">
                <input
                  type="checkbox"
                  checked={needsTyping}
                  disabled={!!active}
                  onChange={(e) => {
                    micFailed.current = false;
                    setNeedsTyping(e.target.checked);
                  }}
                />{' '}
                no microphone — type speech instead
              </label>
            )}
          </div>
        </div>

        {clips.length > 0 && (
          <ol className="clips">
            {clips.map((c) => (
              <li key={c.id}>
                <span className={`who ${c.speaker}`}>{c.speaker}</span>
                {needsTyping ? (
                  <input
                    className="grow"
                    placeholder="what was said"
                    value={c.recognized ?? ''}
                    disabled={!recording && !active}
                    onChange={(e) =>
                      setClips((cs) => cs.map((x) => (x.id === c.id ? { ...x, recognized: e.target.value } : x)))
                    }
                  />
                ) : (
                  <span className="grow">{c.id === active?.id ? 'listening…' : c.recognized || '(nothing recognized)'}</span>
                )}
                {c.audioUrl && <audio controls src={c.audioUrl} />}
              </li>
            ))}
          </ol>
        )}

        {Object.values(steps).some((s) => s !== 'idle') && (
          <ul className="steps">
            {STEPS.map(([id, label]) => (
              <li key={id} className={steps[id]}>
                <span className="dot" /> {label}
              </li>
            ))}
          </ul>
        )}
        {error && (
          <div className="error">
            Speech labeling failed: {error}
            <div className="row">
              <button onClick={() => runLabels()}>Retry</button>
              <button className="ghost" onClick={() => runLabels(true)}>
                Continue — label all speech by hand
              </button>
            </div>
          </div>
        )}
        {last && (
          <>
            <h4>Recorded: {last.name}</h4>
            <SceneTable recording={last} />
          </>
        )}
      </aside>
    </div>
  );
}

function idleSteps(): Record<StepId, StepState> {
  return { extract: 'idle', gestures: 'idle', transcribe: 'idle', labels: 'idle', compose: 'idle' };
}
