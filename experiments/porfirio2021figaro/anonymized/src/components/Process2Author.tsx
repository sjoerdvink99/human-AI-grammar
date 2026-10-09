import { useState } from 'react';
import type { Anchor, Project } from '../../shared/types';
import type { StepProps } from '../App';
import { api, audioUrl, blobToBase64 } from '../api';
import PlanView, { CATEGORY_COLOR, roomColor } from './PlanView';
import Recorder from './Recorder';
import RoomTables from './RoomTables';

/** The automatic steps of process 2 that follow the human `specify` step. */
const STEPS = [
  { path: 'p2/extract', label: 'tool_2 extract — trigger zones (r6)', done: (p: Project) => !!p.r6 },
  { path: 'p2/assign', label: 'tool_1 assign — room of each zone (r7)', done: (p: Project) => !!p.r7 },
  { path: 'p2/transcribe', label: 'tool_3 translate — transcripts (r8)', done: (p: Project) => !!p.r8 },
  { path: 'p2/classify', label: 'model assign — content categories (r9)', done: (p: Project) => !!p.r9_1 },
  { path: 'p2/compose', label: 'tool_1 compose — room tables (r10)', done: (p: Project) => !!p.r10_1 },
];

let counter = 0;
const newId = (existing: Anchor[]) => {
  let id: string;
  do id = `a${Date.now().toString(36).slice(-4)}${(counter++).toString(36)}`;
  while (existing.some((a) => a.id === id));
  return id;
};

export default function Process2Author({ project, setProject, goTo }: StepProps) {
  const plan = project.r1!;
  const [selected, setSelected] = useState<string | null>(project.r3[0]?.id ?? null);
  const [running, setRunning] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tts, setTts] = useState('');
  const [busy, setBusy] = useState(false);

  const call = async (path: string, body: unknown) => {
    setError(null);
    try {
      setProject(await api(path, body));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // ---- human specify: r3, r4, r5 ----
  const setAnchors = (anchors: Anchor[]) => call('p2/specify', { anchors, radius: project.r4 });
  const addAnchor = (x: number, y: number) => {
    const a = { id: newId(project.r3), x: Math.round(x), y: Math.round(y) };
    setSelected(a.id);
    setAnchors([...project.r3, a]);
  };
  const removeAnchor = (id: string) => {
    setAnchors(project.r3.filter((a) => a.id !== id));
    if (selected === id) setSelected(null);
  };
  const uploadClip = async (anchorId: string, blob: Blob, liveTranscript = '') => {
    setBusy(true);
    await call('p2/clip', { anchorId, mime: blob.type || 'audio/webm', dataBase64: await blobToBase64(blob), liveTranscript });
    setBusy(false);
  };
  const synthClip = async (anchorId: string) => {
    setBusy(true);
    await call('p2/clip-tts', { anchorId, text: tts });
    setBusy(false);
    setTts('');
  };

  // ---- automatic chain: extract -> assign -> translate -> model assign -> compose ----
  const runFrom = async (start: number) => {
    setError(null);
    for (let i = start; i < STEPS.length; i++) {
      setRunning(i);
      try {
        setProject(await api(STEPS[i].path, {}));
      } catch (e) {
        setError(`${STEPS[i].label}: ${(e as Error).message}`);
        setRunning(null);
        return;
      }
    }
    setRunning(null);
  };
  const firstUndone = STEPS.findIndex((s) => !s.done(project));

  const sel = project.r3.find((a) => a.id === selected);
  const selClip = sel && project.r5.find((c) => c.anchorId === sel.id);
  const zoneOf = (a: Anchor) => project.r6?.find((z) => z.anchorId === a.id);
  const index = (id: string) => project.r3.findIndex((a) => a.id === id) + 1;

  return (
    <section className="split">
      <div className="panel">
        <h2>2 · Place clips</h2>
        <p className="hint">Click the plan to place a trigger point, then give it an audio clip. The radius sets how close a visitor must come.</p>
        <label className="field">
          Trigger radius (r4): <b>{project.r4}</b> units
          <input type="range" min={20} max={200} step={5} value={project.r4}
            onChange={(e) => setProject({ ...project, r4: +e.target.value })}
            onMouseUp={() => call('p2/specify', { anchors: project.r3, radius: project.r4 })}
            onKeyUp={() => call('p2/specify', { anchors: project.r3, radius: project.r4 })} />
        </label>

        <ul className="anchors">
          {project.r3.map((a, i) => {
            const clip = project.r5.find((c) => c.anchorId === a.id);
            const z = zoneOf(a);
            const room = z && project.r7?.find((r) => r.zoneId === z.id)?.room;
            const tr = z && project.r8?.find((t) => t.zoneId === z.id);
            const lab = z && project.r9_1?.find((l) => l.zoneId === z.id);
            return (
              <li key={a.id} className={a.id === selected ? 'sel' : ''} onClick={() => setSelected(a.id)}>
                <div className="li-head">
                  <b>#{i + 1}</b> <span className="muted">({a.x}, {a.y})</span>
                  {room && <span className="chip" style={{ background: roomColor(plan, room) }}>{room}</span>}
                  {lab && <span className="chip" style={{ background: CATEGORY_COLOR[lab.category] }} title={lab.rationale}>{lab.category} {lab.confidence.toFixed(2)}</span>}
                  {!clip && <span className="warn">needs clip</span>}
                </div>
                {tr && <div className="transcript">“{tr.text || '—'}” <span className="muted">[{tr.source}]</span></div>}
              </li>
            );
          })}
        </ul>

        {sel && (
          <div className="card">
            <div className="li-head">
              <h3>Point #{index(sel.id)}</h3>
              <button className="ghost" onClick={() => removeAnchor(sel.id)}>Delete point</button>
            </div>
            {selClip ? <audio controls src={audioUrl(selClip.file)} /> : <p className="muted">No clip yet.</p>}
            <Recorder onDone={(b, t) => uploadClip(sel.id, b, t)} />
            <label className="button">
              Upload audio file
              <input type="file" accept="audio/*" hidden onChange={(e) => e.target.files?.[0] && uploadClip(sel.id, e.target.files[0])} />
            </label>
            <div className="tts">
              <textarea placeholder="…or type a script to synthesise with text-to-speech" value={tts} onChange={(e) => setTts(e.target.value)} rows={3} />
              <button disabled={!tts.trim() || busy} onClick={() => synthClip(sel.id)}>Synthesise clip</button>
            </div>
            {busy && <p className="muted">Saving clip…</p>}
          </div>
        )}

        <div className="card">
          <h3>Build tour data</h3>
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li key={s.path} className={running === i ? 'running' : s.done(project) ? 'done' : ''}>
                {s.label} {running === i && <span className="spinner" />}
              </li>
            ))}
          </ol>
          <div className="row">
            <button className="primary" disabled={running !== null || project.r3.length === 0} onClick={() => runFrom(0)}>
              {project.r10_1 ? 'Rebuild all' : 'Build'}
            </button>
            {project.r8 && (
              <button disabled={running !== null} onClick={() => runFrom(3)} title="Ask the model again (classification can vary between runs)">
                Re-run classification
              </button>
            )}
            {firstUndone > 0 && running === null && <button onClick={() => runFrom(firstUndone)}>Resume</button>}
          </div>
          {error && <p className="error">{error}</p>}
          {project.r10_1 && <button className="primary" onClick={() => goTo(3)}>Next: review labels →</button>}
        </div>
      </div>

      <div className="stage">
        <PlanView plan={plan} image={project.r2!} onClick={(x, y, e) => { if ((e.target as Element).tagName === 'svg') addAnchor(x, y); }}>
          {project.r3.map((a, i) => {
            const z = zoneOf(a);
            const room = z && project.r7?.find((r) => r.zoneId === z.id)?.room;
            const color = room ? roomColor(plan, room) : '#3a63b8';
            return (
              <g key={a.id} onClick={(e) => { e.stopPropagation(); setSelected(a.id); }} className="anchor">
                {z ? (
                  <polygon points={z.polygon.map((p) => p.join(',')).join(' ')} fill={color} fillOpacity={0.22} stroke={color} strokeWidth={2} />
                ) : (
                  <circle cx={a.x} cy={a.y} r={project.r4} fill="#3a63b8" fillOpacity={0.08} stroke="#3a63b8" strokeDasharray="6 4" />
                )}
                <circle cx={a.x} cy={a.y} r={a.id === selected ? 15 : 12} fill={project.r5.some((c) => c.anchorId === a.id) ? color : '#fff'} stroke={color} strokeWidth={3} />
                <text x={a.x} y={a.y + 5} textAnchor="middle" fontSize={14} fontWeight={700} fill={project.r5.some((c) => c.anchorId === a.id) ? '#fff' : color}>{i + 1}</text>
              </g>
            );
          })}
        </PlanView>
        {project.r10_1 && (
          <>
            <h3>Room tables (r10)</h3>
            <RoomTables tables={project.r10_1} />
          </>
        )}
      </div>
    </section>
  );
}
