import { useEffect, useMemo, useRef, useState } from 'react';
import type { Box, Detection, FrameAnnotation, SoundPrediction, SoundScore } from '../../../shared/types';
import { SILENCE } from '../../../shared/types';
import { selectSoundingBoxes, SOUNDING_THRESHOLD } from '../../../shared/tools/select';
import { predictNextFrame } from '../../../shared/tools/propagate';
import { api } from '../api';
import type { ProjectState } from '../state';
import { FrameCanvas, OverlayBox, SOURCE_COLORS } from '../components/FrameCanvas';
import { ClipPlayer } from '../components/ClipPlayer';

type StepStatus = 'idle' | 'running' | 'done' | 'error';
interface Suggestions {
  detections: Detection[]; // candidate_boxes_1* + object_types_1*
  predictions: SoundPrediction[]; // sound_predictions_1*
  scores: SoundScore[]; // sound_scores_1*
  status: { detect: StepStatus; tag: StepStatus; ground: StepStatus };
  error?: string;
}
const EMPTY: Suggestions = { detections: [], predictions: [], scores: [], status: { detect: 'idle', tag: 'idle', ground: 'idle' } };

export function Annotator({ s, index, setIndex }: { s: ProjectState; index: number; setIndex: (i: number) => void }) {
  const { project } = s;
  const frame = project.frames[index]; // frame_1
  const clip = project.audioClips[index]; // audio_clip_1
  const [mode, setMode] = useState<'keyframe' | 'next-frame'>('keyframe');
  const [sugg, setSugg] = useState<Suggestions>(EMPTY);
  const [showFiltered, setShowFiltered] = useState(false);
  // Process 1 human select
  const [chosenBoxId, setChosenBoxId] = useState<string | null>(null);
  const [chosenSound, setChosenSound] = useState<string | null>(null);
  // Process 2 human specify / select
  const [manualOpen, setManualOpen] = useState(false);
  const [manualSound, setManualSound] = useState('');
  const [manualObject, setManualObject] = useState('');
  const [manualBox, setManualBox] = useState<Box | null>(null);
  const [drawMode, setDrawMode] = useState(false);
  // Process 4
  const [proposal, setProposal] = useState<{ annotation: FrameAnnotation; warning: string | null } | null>(null);
  const runId = useRef(0);

  const existing = s.annotationByFrame.get(index);
  const isKeyframe = s.keyframeAnnotations.some((k) => k.frameIndex === index);

  // Reset per-frame selections.
  useEffect(() => {
    setChosenBoxId(null);
    setChosenSound(null);
    setManualBox(null);
    setDrawMode(false);
    setSugg(EMPTY);
    if (proposal && proposal.annotation.frameIndex !== index) setProposal(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  /** Process 1: model_1 extract -> model_2 assign -> model_3 evaluate, then tool select. */
  async function runModels(force = false) {
    const id = ++runId.current;
    const live = () => id === runId.current;
    const st = { detect: 'running', tag: 'idle', ground: 'idle' } as Suggestions['status'];
    setSugg({ ...EMPTY, status: { ...st } });
    try {
      const detections = await api.detect(project.video.id, index, force);
      if (!live()) return;
      st.detect = 'done'; st.tag = 'running';
      setSugg((p) => ({ ...p, detections, status: { ...st } }));
      const predictions = await api.tag(project.video.id, index, [...new Set(detections.map((d) => d.objectType))], force);
      if (!live()) return;
      st.tag = 'done'; st.ground = 'running';
      setSugg((p) => ({ ...p, predictions, status: { ...st } }));
      const scores = await api.ground(project.video.id, index, detections, predictions, force);
      if (!live()) return;
      st.ground = 'done';
      setSugg((p) => ({ ...p, scores, status: { ...st } }));
      // Pre-select the top suggestion; the annotator still has to confirm by saving.
      const top = selectSoundingBoxes(detections, scores)[0];
      if (top) {
        setChosenBoxId(top.id);
        setChosenSound(top.likelySound ?? predictions[0]?.sound ?? null);
      } else if (predictions[0]) setChosenSound(predictions[0].sound);
    } catch (e) {
      if (!live()) return;
      for (const k of ['detect', 'tag', 'ground'] as const) if (st[k] === 'running') st[k] = 'error';
      setSugg((p) => ({ ...p, status: { ...st }, error: (e as Error).message }));
    }
  }

  // Trigger: the annotator opens a frame in keyframe mode.
  useEffect(() => {
    if (mode === 'keyframe') void runModels();
    else runId.current++;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, mode]);

  // tool select: sounding_boxes_1*
  const soundingBoxes = useMemo(() => selectSoundingBoxes(sugg.detections, sugg.scores), [sugg.detections, sugg.scores]);
  const chosenBox = soundingBoxes.find((b) => b.id === chosenBoxId) ?? sugg.detections.find((d) => d.id === chosenBoxId) ?? null;

  // Process 1 human compose -> frame_annotation_1; tool compose -> keyframe_annotations_1*
  async function saveSuggested() {
    if (!chosenSound) return;
    const ann: FrameAnnotation = chosenSound === SILENCE
      ? { frameIndex: index, sound: SILENCE, box: null, source: 'keyframe', confirmed: true }
      : { frameIndex: index, sound: chosenSound, box: chosenBox!.box, objectType: chosenBox!.objectType, source: 'keyframe', confirmed: true };
    await s.saveKeyframe(ann);
  }
  // Process 2 human compose + tool compose
  async function saveManual() {
    const sound = manualSound.trim().toLowerCase();
    if (!sound || !manualBox) return;
    await s.saveKeyframe({
      frameIndex: index, sound, box: manualBox, objectType: manualObject.trim().toLowerCase() || undefined, source: 'manual', confirmed: true,
    });
    setManualOpen(false);
    setManualSound('');
    setManualObject('');
  }

  // Process 4 tool expand
  function proposeNext(from: FrameAnnotation | undefined = existing) {
    if (!from) return;
    const p = predictNextFrame(from, project.frames, project.audioClips);
    if (!p) return;
    setProposal(p);
    setIndex(p.annotation.frameIndex);
  }
  // Process 4 human evaluate (confirmation_1) + tool compose
  async function confirm(accept: boolean) {
    if (!proposal) return;
    if (accept) {
      const ann = { ...proposal.annotation, confirmed: true };
      await s.commitNextFrame(ann);
      proposeNext(ann); // continue frame by frame until the annotator rejects
    } else {
      setProposal(null);
      setMode('keyframe'); // annotate this frame manually instead
    }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (proposal && mode === 'next-frame') {
        if (e.key === 'a' || e.key === 'Enter') void confirm(true);
        if (e.key === 'r') void confirm(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- overlays
  const overlays: OverlayBox[] = [];
  if (mode === 'keyframe') {
    const soundingIds = new Set(soundingBoxes.map((b) => b.id));
    for (const d of sugg.detections) {
      const sc = sugg.scores.find((x) => x.detectionId === d.id);
      const sounding = soundingIds.has(d.id);
      if (!sounding && !showFiltered) continue;
      overlays.push({
        id: d.id,
        box: d.box,
        label: `${d.objectType}${sc ? ` · ${(sc.score * 100).toFixed(0)}%` : ''}`,
        color: d.id === chosenBoxId ? '#facc15' : sounding ? '#60a5fa' : '#94a3b8',
        dashed: !sounding,
        faint: !sounding,
        selected: d.id === chosenBoxId,
      });
    }
    if (manualBox) overlays.push({ id: 'manual', box: manualBox, label: manualSound || 'manual box', color: '#f472b6', selected: true });
  }
  if (existing?.box && !(proposal && mode === 'next-frame'))
    overlays.push({ id: 'existing', box: existing.box, label: `saved: ${existing.sound}`, color: SOURCE_COLORS[existing.source], dashed: !existing.confirmed });
  if (proposal && mode === 'next-frame' && proposal.annotation.box)
    overlays.push({ id: 'proposal', box: proposal.annotation.box, label: `predicted: ${proposal.annotation.sound}`, color: SOURCE_COLORS['next-frame'], dashed: true });

  const steps: [keyof Suggestions['status'], string][] = [
    ['detect', 'model_1 · object detection'],
    ['tag', 'model_2 · audio tagging'],
    ['ground', 'model_3 · audio-visual grounding'],
  ];

  return (
    <div className="annotator">
      <div className="toolbar">
        <div className="seg">
          <button className={mode === 'keyframe' ? 'on' : ''} onClick={() => { setMode('keyframe'); setProposal(null); }}>Keyframe mode</button>
          <button className={mode === 'next-frame' ? 'on' : ''} onClick={() => setMode('next-frame')} data-testid="mode-next">Next-frame mode</button>
        </div>
        {s.nextKeyframe !== null && (
          <button className="accent" onClick={() => { setMode('keyframe'); setIndex(s.nextKeyframe!); }} data-testid="goto-suggested">
            Go to suggested keyframe #{s.nextKeyframe}
          </button>
        )}
        {s.nextKeyframe === null && s.keyframeAnnotations.length > 0 && <span className="ok">All keyframe intervals are consistent ✓</span>}
      </div>

      <div className="annotator-body">
        <div className="stage">
          <FrameCanvas
            src={frame.url}
            boxes={overlays}
            onBoxClick={(id) => mode === 'keyframe' && id !== 'existing' && id !== 'manual' && setChosenBoxId(id)}
            drawMode={drawMode}
            onDraw={(b) => { setManualBox(b); setDrawMode(false); }}
          />
          <div className="stage-meta">
            <span>Frame {index} · {frame.time.toFixed(2)} s {isKeyframe && <b className="tag kf">keyframe</b>}</span>
            <ClipPlayer videoUrl={project.video.url} start={clip.start} end={clip.end} />
            <img className="spec" src={clip.spectrogramUrl} alt="spectrogram" title="Spectrogram of the audio clip (0–8 kHz)" />
            <span className="muted">rms {clip.features.rms.toFixed(2)} · centroid {clip.features.centroidHz} Hz{clip.features.pitchHz ? ` · pitch ${clip.features.pitchHz} Hz` : ''}</span>
          </div>
        </div>

        <aside className="panel">
          {existing && (
            <div className="card saved">
              <div className="card-title">Saved annotation</div>
              <div>
                <span className="dot" style={{ background: SOURCE_COLORS[existing.source] }} /> 🔊 <b>{existing.sound}</b>
                {existing.objectType && <> ↔ {existing.objectType}</>} <span className="muted">({existing.source})</span>
              </div>
              {isKeyframe && <button className="link" onClick={() => s.deleteKeyframe(index)}>Remove keyframe</button>}
            </div>
          )}

          {mode === 'keyframe' && (
            <>
              <div className="card">
                <div className="card-title">
                  Model suggestions
                  <button className="link" onClick={() => runModels(true)} disabled={Object.values(sugg.status).includes('running')}>↻ Regenerate</button>
                </div>
                <ul className="steps">
                  {steps.map(([k, label]) => (
                    <li key={k} className={sugg.status[k]}>
                      <span className="st">{sugg.status[k] === 'running' ? <span className="spinner" /> : sugg.status[k] === 'done' ? '✓' : sugg.status[k] === 'error' ? '✗' : '·'}</span>
                      {label}
                    </li>
                  ))}
                </ul>
                {sugg.error && <div className="error">{sugg.error}</div>}
              </div>

              <div className="card">
                <div className="card-title">Sound types heard</div>
                <div className="chips" data-testid="sound-chips">
                  {sugg.predictions.map((p) => (
                    <button key={p.sound} className={`chip ${chosenSound === p.sound ? 'on' : ''}`} onClick={() => setChosenSound(p.sound)}>
                      {p.sound} <span className="prob">{(p.probability * 100).toFixed(0)}%</span>
                    </button>
                  ))}
                  {sugg.status.tag === 'done' && sugg.predictions.length === 0 && <span className="muted">No sound recognised.</span>}
                </div>
              </div>

              <div className="card">
                <div className="card-title">
                  Likely sounding objects
                  <label className="small"><input type="checkbox" checked={showFiltered} onChange={(e) => setShowFiltered(e.target.checked)} /> show silent objects</label>
                </div>
                <ul className="boxes" data-testid="sounding-boxes">
                  {soundingBoxes.map((b) => (
                    <li key={b.id} className={b.id === chosenBoxId ? 'on' : ''} onClick={() => setChosenBoxId(b.id)}>
                      <span>{b.objectType}</span>
                      <span className="bar"><span style={{ width: `${b.score * 100}%` }} /></span>
                      <span className="muted">{b.likelySound ?? '–'}</span>
                    </li>
                  ))}
                  {sugg.status.ground === 'done' && soundingBoxes.length === 0 && (
                    <li className="muted">No object above {SOUNDING_THRESHOLD * 100}% — tick “show silent objects” or draw a box.</li>
                  )}
                </ul>
              </div>

              <div className="card compose">
                <div className="card-title">Link sound → source</div>
                <div>🔊 <b>{chosenSound ?? '— pick a sound —'}</b> ↔ <b>{chosenSound === SILENCE ? 'no object' : chosenBox ? chosenBox.objectType : '— pick a box —'}</b></div>
                <div className="row">
                  <button className="primary" disabled={!chosenSound || (chosenSound !== SILENCE && !chosenBox) || s.saving} onClick={saveSuggested} data-testid="save-keyframe">
                    Save keyframe annotation
                  </button>
                  <button onClick={() => setChosenSound(SILENCE)} title="No sounding object in this frame">Silence</button>
                </div>
                <button className="link" onClick={() => setManualOpen((o) => !o)} data-testid="manual-toggle">
                  {manualOpen ? 'Hide manual entry' : 'Suggestions wrong? Enter sound & draw box manually'}
                </button>
                {manualOpen && (
                  <div className="manual">
                    <input list="vocab" placeholder="Sound type, e.g. dog barking" value={manualSound} onChange={(e) => setManualSound(e.target.value)} data-testid="manual-sound" />
                    <datalist id="vocab">{s.vocabulary.map((v) => <option key={v} value={v} />)}</datalist>
                    <input placeholder="Object (optional), e.g. dog" value={manualObject} onChange={(e) => setManualObject(e.target.value)} />
                    <div className="row">
                      <button className={drawMode ? 'on' : ''} onClick={() => setDrawMode((d) => !d)} data-testid="draw-box">
                        {drawMode ? 'Drag on the frame…' : manualBox ? 'Redraw box' : 'Draw box'}
                      </button>
                      <button className="primary" disabled={!manualSound.trim() || !manualBox || s.saving} onClick={saveManual} data-testid="save-manual">
                        Save manual annotation
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {mode === 'next-frame' && (
            <div className="card">
              <div className="card-title">Frame-by-frame annotation</div>
              {!proposal && (
                <>
                  <p className="muted">Predicts the following frame from this frame's annotation. Use it when sound or appearance change quickly.</p>
                  <button className="primary" disabled={!existing} onClick={() => proposeNext()} data-testid="predict-next">Predict next frame →</button>
                  {!existing && <p className="muted">This frame has no annotation yet — annotate it first in keyframe mode.</p>}
                </>
              )}
              {proposal && (
                <>
                  <div>Predicted for frame {proposal.annotation.frameIndex}: 🔊 <b>{proposal.annotation.sound}</b> {proposal.annotation.objectType && <>↔ {proposal.annotation.objectType}</>}</div>
                  {proposal.warning && <div className="warn">⚠ {proposal.warning}</div>}
                  <div className="row">
                    <button className="primary" onClick={() => confirm(true)} data-testid="accept">✓ Accept (a)</button>
                    <button onClick={() => confirm(false)} data-testid="reject">✗ Reject (r)</button>
                  </div>
                </>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
