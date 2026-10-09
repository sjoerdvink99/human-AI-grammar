import { useRef, useState } from 'react';
import type { PromptDetails, Rect, VideoLayout } from '../../../shared/types';
import { coverFit, loadImage, toPng } from '../imaging';
import { joinAsParticipant, reprepare } from '../processes/p1_prepare';
import { generateBlendedEnvironment, type BlendedResult } from '../processes/p2_blended';
import { adjustPlacement, editSceneRegion, generateFromImagePrior, restoreDesign, restyleEnvironment, type RestyleResult } from '../processes/p3_to_p7';
import { commitScene, withBusy } from '../processes/common';
import { store, useStore } from '../store';
import { Details, Progress, useRun } from './Progress';

const nameOf = (id: string) => store.room.participants.find((p) => p.id === id)?.name ?? id;

// ------------------------------------------------------------------ Process 1 trigger: joining the call
export function JoinPanel() {
  const s = useStore();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const join = async (src: Parameters<typeof joinAsParticipant>[1]) => {
    setError(null);
    try { await joinAsParticipant(name.trim() || `Guest ${s.room.participants.length + 1}`, src); setName(''); }
    catch (e) { setError((e as Error).message); }
  };
  return (
    <section>
      <h3>Participants</h3>
      <p className="hint">Joining runs <i>Prepare Video Sources</i>: the person is segmented from the feed and the area behind them is filled in by the image model.</p>
      <div className="row">
        <input placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="row">
        <button className="primary" onClick={() => join({ kind: 'webcam' })}>Join with camera</button>
        <button onClick={() => fileRef.current?.click()}>Join with image/video…</button>
        <input ref={fileRef} type="file" accept="image/*,video/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void join({ kind: 'file', file: f }); e.target.value = ''; }} />
      </div>
      {error && <div className="error">{error}</div>}
      <ul className="people">
        {s.room.participants.map((p) => {
          const local = s.localIds.has(p.id);
          const status = local ? s.prepStatus[p.id] : s.room.backgrounds[p.id] ? 'ready' : 'preparing…';
          const bg = s.room.backgrounds[p.id];
          return (
            <li key={p.id}>
              <span className="dot" style={{ background: p.color }} />
              <span className="pname">{p.name}{local && ' (this tab)'}</span>
              {bg && <img className="bgthumb" src={bg.png} title="video_background (filled)" />}
              <span className={`status ${status === 'ready' ? 'ok' : status?.startsWith('failed') ? 'bad' : ''}`}>{status ?? 'starting…'}</span>
              {local && status && status !== 'ready' && !status.endsWith('…') && <button onClick={() => reprepare(p.id)}>Retry</button>}
              {local && status === 'ready' && <button title="Re-capture background" onClick={() => reprepare(p.id)}>↻</button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------ Process 2
export function GeneratePanel() {
  const s = useStore();
  const [activity, setActivity] = useState('');
  const [theme, setTheme] = useState('');
  const [preserve, setPreserve] = useState<Record<string, number>>({});
  const [result, setResult] = useState<Partial<BlendedResult>>({});
  const r = useRun();
  const ready = Object.keys(s.room.layout).filter((id) => s.room.backgrounds[id]);
  const go = () => {
    setResult({});
    void r.run((step) => withBusy('Generating blended environment…', () => generateBlendedEnvironment(
      { activity, theme, settings: { preserve: Object.fromEntries(Object.keys(s.room.layout).map((id) => [id, preserve[id] ?? 0.5])) }, layout: s.room.layout, backgrounds: s.room.backgrounds },
      step,
      (p) => setResult((old) => ({ ...old, ...p })),
    )));
  };
  return (
    <section>
      <h3>Generate blended environment</h3>
      <p className="hint">Arrange participants on the stage (drag, scroll to scale), describe the meeting, and choose how much of each person's real background to keep.</p>
      <label>Meeting activity<textarea rows={2} value={activity} onChange={(e) => setActivity(e.target.value)} placeholder="e.g. weekly design critique" /></label>
      <label>Theme<input value={theme} onChange={(e) => setTheme(e.target.value)} placeholder="e.g. cozy mountain cabin" /></label>
      <fieldset>
        <legend>Background preservation</legend>
        {Object.keys(s.room.layout).map((id) => (
          <label key={id} className="slider">
            <span>{nameOf(id)}{!s.room.backgrounds[id] && ' (not ready)'}</span>
            <input type="range" min={0} max={1} step={0.05} value={preserve[id] ?? 0.5} onChange={(e) => setPreserve({ ...preserve, [id]: Number(e.target.value) })} />
            <span className="val">{Math.round((preserve[id] ?? 0.5) * 100)}%</span>
          </label>
        ))}
        {!Object.keys(s.room.layout).length && <div className="hint">No participants yet.</div>}
      </fieldset>
      <button className="primary" disabled={r.running || !ready.length || !(activity.trim() || theme.trim())} onClick={go}>
        {result.environment ? 'Generate again' : 'Generate environment'}
      </button>
      <Progress r={r} onRetry={go} />
      {result.masked && <figure><img src={toPng(result.masked.canvas)} /><figcaption>masked backgrounds (magenta = to be generated)</figcaption></figure>}
      <Details details={result.details} />
      {result.generationPrompt && <div className="prompt"><b>Generation prompt</b><p>{result.generationPrompt}</p></div>}
    </section>
  );
}

// ------------------------------------------------------------------ Process 3
export function PriorPanel() {
  const s = useStore();
  const [uploaded, setUploaded] = useState<HTMLCanvasElement | null>(null);
  const [activity, setActivity] = useState('');
  const [theme, setTheme] = useState('');
  const [structure, setStructure] = useState(0.7);
  const [result, setResult] = useState<Partial<RestyleResult>>({});
  const r = useRun();
  const onFile = async (f: File) => {
    const url = URL.createObjectURL(f);
    const img = await loadImage(url);
    setUploaded(coverFit(img));
    URL.revokeObjectURL(url);
  };
  const go = () => {
    if (!uploaded) return;
    setResult({});
    void r.run((step) => withBusy('Generating from image prior…', () => generateFromImagePrior(
      { uploaded, activity, theme, settings: { structure }, layout: s.room.layout }, step, (p) => setResult((o) => ({ ...o, ...p })),
    )));
  };
  return (
    <section>
      <h3>Environment from an image</h3>
      <p className="hint">Upload a photo of a space; it is restyled while keeping its structure. Arrange participants on the stage first.</p>
      <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }} />
      {uploaded && <figure><img src={toPng(uploaded)} /><figcaption>uploaded environment</figcaption></figure>}
      <label>Meeting activity<textarea rows={2} value={activity} onChange={(e) => setActivity(e.target.value)} /></label>
      <label>Theme<input value={theme} onChange={(e) => setTheme(e.target.value)} /></label>
      <label className="slider"><span>Keep structure</span><input type="range" min={0} max={1} step={0.05} value={structure} onChange={(e) => setStructure(Number(e.target.value))} /><span className="val">{Math.round(structure * 100)}%</span></label>
      <button className="primary" disabled={r.running || !uploaded} onClick={go}>{result.environment ? 'Generate again' : 'Generate from image'}</button>
      <Progress r={r} onRetry={go} />
      <Details details={result.details} />
      {result.prompt && <div className="prompt"><b>Image prompt</b><p>{result.prompt}</p></div>}
    </section>
  );
}

// ------------------------------------------------------------------ Process 4 (loop: restyle again)
export function RestylePanel() {
  const s = useStore();
  const [instruction, setInstruction] = useState('');
  const [structure, setStructure] = useState(0.75);
  const [rounds, setRounds] = useState<{ instruction: string; result: RestyleResult; thumb: string }[]>([]);
  const [current, setCurrent] = useState<Partial<RestyleResult>>({});
  const r = useRun();
  const env = s.room.environment;
  const go = async () => {
    if (!env) return;
    setCurrent({});
    const res = await r.run((step) => withBusy('Restyling environment…', () => restyleEnvironment(
      { environment: env.png, instruction, settings: { structure }, layout: s.room.layout }, step, (p) => setCurrent((o) => ({ ...o, ...p })),
    )));
    if (res) setRounds((rs) => [...rs, { instruction, result: res, thumb: res.environment.toDataURL('image/jpeg', 0.7) }]);
  };
  return (
    <section>
      <h3>Restyle environment</h3>
      {!env && <p className="hint">Generate an environment first.</p>}
      <label>New activity or theme<textarea rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="e.g. same room, but at night with neon lights" /></label>
      <label className="slider"><span>Keep structure</span><input type="range" min={0} max={1} step={0.05} value={structure} onChange={(e) => setStructure(Number(e.target.value))} /><span className="val">{Math.round(structure * 100)}%</span></label>
      <button className="primary" disabled={r.running || !env || !instruction.trim()} onClick={() => void go()}>{rounds.length ? 'Restyle again' : 'Restyle'}</button>
      <Progress r={r} onRetry={() => void go()} />
      <Details details={current.details} />
      {current.prompt && <div className="prompt"><b>Restyle prompt</b><p>{current.prompt}</p></div>}
      {rounds.length > 0 && (
        <>
          <h4>Rounds</h4>
          <div className="gallery">
            {rounds.map((rd, i) => (
              <button key={i} className="thumb" title={rd.instruction} onClick={() => commitScene(rd.result.environment, rd.result.svg, rd.result.foreground, s.room.layout)}>
                <img src={rd.thumb} /><span>{i + 1}. {rd.instruction}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ Process 5
export function EditPanel({ region, onRegion }: { region: Rect | null; onRegion: (r: Rect | null) => void }) {
  const s = useStore();
  const [instruction, setInstruction] = useState('');
  const r = useRun();
  const env = s.room.environment;
  const go = () => {
    if (!env || !region) return;
    void r.run((step) => withBusy('Editing a region…', () => editSceneRegion({ environment: env.png, region, instruction, layout: s.room.layout }, step))).then((res) => { if (res) onRegion(null); });
  };
  return (
    <section>
      <h3>Edit a region</h3>
      {!env ? <p className="hint">Generate an environment first.</p> : <p className="hint">Drag on the stage to outline the area to change, then describe the change.</p>}
      {region && <div className="hint">Region: {Math.round(region.w * 100)}% × {Math.round(region.h * 100)}% at ({Math.round(region.x * 100)}%, {Math.round(region.y * 100)}%) <button onClick={() => onRegion(null)}>Clear</button></div>}
      <label>Instruction<textarea rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="e.g. add a potted fern / remove the lamp" /></label>
      <button className="primary" disabled={r.running || !env || !region || !instruction.trim()} onClick={go}>Apply edit</button>
      <Progress r={r} onRetry={go} />
    </section>
  );
}

// ------------------------------------------------------------------ Process 6
export function LayoutPanel({ snap, setSnap, showSegments, setShowSegments }: { snap: boolean; setSnap: (b: boolean) => void; showSegments: boolean; setShowSegments: (b: boolean) => void }) {
  const s = useStore();
  const auto = () => store.setLayout(adjustPlacement(s.room.layout, null, s.room.foreground, true));
  return (
    <section>
      <h3>Participant placement</h3>
      <p className="hint">Drag participants on the stage; scroll over a participant to resize. With snapping on, a dropped participant is seated behind the nearest furniture.</p>
      <label className="check"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Seat behind furniture when dropped</label>
      <label className="check"><input type="checkbox" checked={showSegments} onChange={(e) => setShowSegments(e.target.checked)} /> Show foreground objects</label>
      <button className="primary" disabled={!s.room.foreground.length || !Object.keys(s.room.layout).length} onClick={auto}>Auto-arrange around furniture</button>
      {!s.room.foreground.length && <p className="hint">No foreground objects segmented yet.</p>}
      <ul className="people">
        {Object.entries(s.room.layout).map(([id, p]) => (
          <li key={id}>
            <span className="pname">{nameOf(id)}</span>
            <input type="range" min={0.12} max={1.1} step={0.01} value={p.scale} onChange={(e) => store.setLayout({ ...s.room.layout, [id]: { ...p, scale: Number(e.target.value) } })} />
          </li>
        ))}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------ Process 7
export function HistoryPanel() {
  const s = useStore();
  const current = s.room.environment?.historyId;
  return (
    <section>
      <h3>History</h3>
      {!s.room.history.length && <p className="hint">Generated environments appear here.</p>}
      <div className="gallery">
        {[...s.room.history].reverse().map((h) => (
          <button key={h.id} className={`thumb ${h.id === current ? 'current' : ''}`} onClick={() => restoreDesign(h)}>
            <img src={h.thumbnail} />
            <span>{h.label}</span>
            <small>{new Date(h.time).toLocaleTimeString()}</small>
          </button>
        ))}
      </div>
    </section>
  );
}

export type { PromptDetails, VideoLayout };
