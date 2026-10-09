// Process 2: patient_video + cmas_action + exemplar_videos + animation_library → … → final_grade
import { useEffect, useMemo, useRef, useState } from 'react';
import { getAnimation } from '../../shared/animations';
import type { Assessment, TrainingVideo } from '../../shared/types';
import { api, frameUrl, videoUrl, type Meta } from './api';
import { composeAugmentedScene } from './compose';
import { extractKeyframes } from './frames';

export function AssessmentsView({ meta }: { meta: Meta }) {
  const [list, setList] = useState<Assessment[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [training, setTraining] = useState<TrainingVideo[]>([]);
  const current = list.find((a) => a.id === currentId) ?? null;

  const refresh = () => api.assessments().then(setList);
  useEffect(() => { void refresh(); void api.trainingVideos().then(setTraining); }, []);
  // poll while anything is running
  useEffect(() => {
    if (!list.some((a) => a.status === 'running')) return;
    const t = setInterval(() => void refresh(), 2000);
    return () => clearInterval(t);
  }, [list]);

  return (
    <div className="split">
      <aside className="sidebar">
        <NewAssessment meta={meta} training={training} onCreated={(a) => { void refresh(); setCurrentId(a.id); }} />
        <h3>Assessments</h3>
        {list.length === 0 && <p className="muted small">None yet.</p>}
        <ul className="alist">
          {list.map((a) => {
            const act = meta.actions.find((x) => x.id === a.cmasAction)!;
            return (
              <li key={a.id} className={a.id === currentId ? 'active' : ''} onClick={() => setCurrentId(a.id)}>
                <img src={frameUrl(a.patientVideo, 0)} alt="" />
                <div>
                  <div className="small"><strong>{act.number}. {act.name}</strong></div>
                  <div className="muted small">{new Date(a.createdAt).toLocaleString()}</div>
                  <StatusPill a={a} />
                </div>
              </li>
            );
          })}
        </ul>
      </aside>
      <section className="detail">
        {current ? <AssessmentDetail key={current.id} meta={meta} a={current} onChange={refresh} onDeleted={() => { setCurrentId(null); void refresh(); }} />
          : <p className="muted empty">Start a new assessment or pick one from the list.</p>}
      </section>
    </div>
  );
}

function StatusPill({ a }: { a: Assessment }) {
  const label = { running: 'Analysing…', review: 'Awaiting clinician', error: 'Failed', final: `Final grade ${a.finalGrade}` }[a.status];
  return <span className={`pill ${a.status}`}>{label}</span>;
}

function NewAssessment({ meta, training, onCreated }: { meta: Meta; training: TrainingVideo[]; onCreated: (a: Assessment) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [actionId, setActionId] = useState(meta.actions[0].id);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const exemplarCount = training.filter((t) => t.exemplar && t.actionId === actionId).length;

  async function start() {
    if (!file) return;
    setError(null);
    try {
      setBusy('Extracting keyframes…');
      const extracted = await extractKeyframes(file);
      setBusy('Uploading…');
      const a = await api.upload<Assessment>('assessments', file, extracted, { cmasAction: actionId });
      setFile(null);
      (document.getElementById('patient-file') as HTMLInputElement).value = '';
      onCreated(a);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="panel">
      <h3>New assessment</h3>
      <label className="field">Patient video
        <input id="patient-file" type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <label className="field">CMAS item
        <select value={actionId} onChange={(e) => setActionId(e.target.value)}>
          {meta.actions.map((a) => <option key={a.id} value={a.id}>{a.number}. {a.name}</option>)}
        </select>
      </label>
      <div className={`small ${exemplarCount ? 'muted' : 'warn'}`}>
        {exemplarCount
          ? `${exemplarCount} exemplar video${exemplarCount > 1 ? 's' : ''} for this item will be used.`
          : 'No exemplars selected for this item — grading will rely on the grade definitions only.'}
      </div>
      <button className="primary" disabled={!file || !!busy} onClick={start}>{busy ?? 'Run assessment'}</button>
      {error && <div className="error small">{error}</div>}
    </div>
  );
}

function elapsed(from?: string, to?: string) {
  if (!from) return '';
  const s = ((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 1000;
  return `${s.toFixed(0)} s`;
}

function AssessmentDetail({ meta, a, onChange, onDeleted }: { meta: Meta; a: Assessment; onChange: () => void; onDeleted: () => void }) {
  const action = meta.actions.find((x) => x.id === a.cmasAction)!;
  const ready = a.status === 'review' || a.status === 'final';

  async function retry() { await api.retry(a.id); onChange(); }
  async function del() { if (confirm('Delete this assessment?')) { await api.deleteAssessment(a.id); onDeleted(); } }

  return (
    <div>
      <div className="detail-head">
        <div>
          <h2>{action.number}. {action.name}</h2>
          <div className="muted small">{a.patientVideo.originalName} · {a.patientVideo.duration.toFixed(1)} s · {a.exemplarIds.length} exemplars</div>
        </div>
        <button className="link danger" disabled={a.status === 'running'} onClick={del}>Delete</button>
      </div>

      {!ready && (
        <div className="panel">
          <h3>{a.status === 'error' ? 'Analysis failed' : 'Analysing video…'}</h3>
          <ol className="steps">
            {meta.steps.map((s) => {
              const st = a.steps[s.id];
              return (
                <li key={s.id} className={st.state}>
                  <span className="dot" />
                  <span className="mono">{s.label}</span>
                  <span className="muted small">{st.state === 'running' ? `running ${elapsed(st.startedAt)}` : st.state === 'done' ? elapsed(st.startedAt, st.finishedAt) : st.state}</span>
                  {st.error && <div className="error small">{st.error}</div>}
                </li>
              );
            })}
          </ol>
          {a.status === 'error' && <button className="primary" onClick={retry}>Retry from failed step</button>}
          <video className="preview" src={videoUrl(a.patientVideo)} controls muted />
        </div>
      )}

      {ready && <Review meta={meta} a={a} onChange={onChange} />}
    </div>
  );
}

/** human_2 evaluate over patient_video + machine_grade + augmented_scene */
function Review({ meta, a, onChange }: { meta: Meta; a: Assessment; onChange: () => void }) {
  const action = meta.actions.find((x) => x.id === a.cmasAction)!;
  const [choice, setChoice] = useState<number | null>(a.finalGrade ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function commit() {
    if (choice == null) return;
    setSaving(true);
    setError(null);
    try { await api.finalGrade(a.id, choice); onChange(); } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  }

  return (
    <div className="review">
      <AugmentedSceneView a={a} />
      <div className="panel grade-panel">
        <div className="machine-grade">
          <div className="muted small">Machine grade</div>
          <div className="big">{a.machineGrade}<span> / {action.maxGrade}</span></div>
          <div className="small">{action.gradeDescriptions[a.machineGrade!]}</div>
        </div>
        <h3>Your grade</h3>
        <div className="grade-buttons">
          {action.gradeDescriptions.map((d, g) => (
            <button key={g} className={`grade ${choice === g ? 'chosen' : ''}`} onClick={() => setChoice(g)}>
              <strong>{g}</strong>
              <span>{d}</span>
              {g === a.machineGrade && <em>machine</em>}
            </button>
          ))}
        </div>
        <button className="primary" disabled={choice == null || saving || choice === a.finalGrade} onClick={commit}>
          {a.status === 'final' ? 'Update final grade' : 'Confirm final grade'}
        </button>
        {a.status === 'final' && <div className="ok small">Final grade {a.finalGrade} recorded {new Date(a.finalizedAt!).toLocaleString()}.</div>}
        {error && <div className="error small">{error}</div>}
      </div>
    </div>
  );
}

/** patient_video with the tool_3-composed augmented_scene drawn over it */
function AugmentedSceneView({ a }: { a: Assessment }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [layers, setLayers] = useState({ motion: true, joints: true });
  const layersRef = useRef(layers);
  layersRef.current = layers;

  const scene = useMemo(() => {
    const anim = getAnimation(a.virtualMotionId!);
    if (!anim || !a.arPlacement) return null;
    return composeAugmentedScene(anim, a.arPlacement, a.jointHighlights ?? [], a.patientVideo.keyframes);
  }, [a]);

  useEffect(() => {
    if (!scene) return;
    let raf = 0;
    const start = performance.now();
    const loop = () => {
      const c = canvasRef.current, v = videoRef.current;
      if (c && v) {
        const rect = v.getBoundingClientRect();
        if (c.width !== Math.round(rect.width) || c.height !== Math.round(rect.height)) {
          c.width = Math.round(rect.width);
          c.height = Math.round(rect.height);
        }
        scene.draw(c.getContext('2d')!, v.currentTime, (performance.now() - start) / 1000, layersRef.current);
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [scene]);

  const anim = a.virtualMotionId ? getAnimation(a.virtualMotionId) : undefined;
  return (
    <div className="panel scene-panel">
      <div className="scene" style={{ aspectRatio: `${a.patientVideo.width} / ${a.patientVideo.height}` }}>
        <video ref={videoRef} src={videoUrl(a.patientVideo)} controls loop muted playsInline />
        <canvas ref={canvasRef} />
      </div>
      <div className="layer-toggles">
        <label><input type="checkbox" checked={layers.motion} onChange={(e) => setLayers({ ...layers, motion: e.target.checked })} /> <span className="swatch teal" /> Virtual motion{anim ? `: ${anim.title}` : ''}</label>
        <label><input type="checkbox" checked={layers.joints} onChange={(e) => setLayers({ ...layers, joints: e.target.checked })} /> <span className="swatch orange" /> Highlighted joints</label>
      </div>
    </div>
  );
}
