import { useState, type ReactNode } from 'react';
import { ARRANGE_OPS, LABELS, STYLES, type ArrangeOp, type Label, type LayoutRequest, type ObjectRequest, type RegionInstruction, type RegionRequest, type SceneRequest, type Style, type Visual } from '../../shared/types.ts';
import * as api from '../api.ts';
import type { AppState } from '../state.ts';
import {
  addRegion, arrange, composeIntoScene, composeRegionInstructions, describeObjectRequest, recordsToLayout, recordsToScene,
  recordsToVisuals, requestToRegion, sceneToLayout,
} from '../tools.ts';
import { ShapeSvg } from './ShapeSvg.tsx';
import { VoiceInput } from './VoiceInput.tsx';

// ---------- small display helpers ----------

export function Rep({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div className="rep">
      <div className="rep-title"><span className="rep-id">{id}</span>{title}</div>
      <div className="rep-body">{children}</div>
    </div>
  );
}

function RecordView({ value }: { value: object }) {
  return (
    <dl className="record">
      {Object.entries(value).map(([k, v]) => (
        <div key={k}><dt>{k}</dt><dd>{Array.isArray(v) ? (v.length ? v.join(', ') : '—') : String(v)}</dd></div>
      ))}
    </dl>
  );
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- Process 1 + 7: voice → object candidates → place into region ----------

export function ObjectPanel({ app }: { app: AppState }) {
  const [transcript, setTranscript] = useState('');            // r4
  const [request, setRequest] = useState<ObjectRequest | null>(null); // r5
  const [readback, setReadback] = useState('');                // r34
  const [readbackAudio, setReadbackAudio] = useState<string | null>(null); // r35
  const [candidates, setCandidates] = useState<Visual[]>([]);  // r7
  const [chosen, setChosen] = useState<string | null>(null);   // r8
  const [error, setError] = useState<string | null>(null);

  const generate = async (req: ObjectRequest) => {
    app.setBusy(`Generating ${req.count} candidates of “${req.subject}”…`);
    setCandidates([]); setChosen(null);
    try {
      const recs = await api.generateObjects(req, app.region);       // model_3 generate~
      const vis = recordsToVisuals(recs);                              // tool translate
      setCandidates(vis);
      app.setLibrary((l) => [...vis, ...l].slice(0, 200));
    } catch (e) { setError(errMsg(e)); } finally { app.setBusy(null); }
  };

  const onTranscript = async (t: string) => {
    setError(null); setTranscript(t); setRequest(null); setCandidates([]); setReadback(''); setReadbackAudio(null);
    app.setBusy('Understanding request…');
    try {
      const req = await api.extract('object', t);                      // model_2 extract
      setRequest(req);
      // Process 7: r5 → tool translate → r34 → model_4 translate → r35
      const sentence = describeObjectRequest(req);
      setReadback(sentence);
      if (app.speakBack) api.speak(sentence).then(setReadbackAudio);
      await generate(req);
    } catch (e) { setError(errMsg(e)); app.setBusy(null); }
  };

  const place = () => {
    const v = candidates.find((c) => c.id === chosen);
    if (!v || !app.region) return;
    app.setScene((s) => composeIntoScene(s, v, app.region!));    // tool compose
    app.setRegion(null); setCandidates([]); setChosen(null); setRequest(null); setTranscript('');
  };

  return (
    <div className="panel">
      <h2>Add an object</h2>
      <ol className="howto">
        <li>Drag on the canvas to mark where it goes.</li>
        <li>Say what to draw there.</li>
        <li>Pick one candidate and place it.</li>
      </ol>
      <div className="row">
        <button className={app.tool === 'region' ? 'active' : ''} onClick={() => app.setTool('region')}>▭ Draw region</button>
        <button className={app.tool === 'select' ? 'active' : ''} onClick={() => app.setTool('select')}>↖ Select / edit</button>
      </div>
      <Rep id="r3" title="Region">{app.region ? `${Math.round(app.region.w)}×${Math.round(app.region.h)} at (${Math.round(app.region.x)}, ${Math.round(app.region.y)})` : <span className="muted">none yet</span>}</Rep>
      <VoiceInput label="Speak object" onTranscript={onTranscript} disabled={!app.region || !!app.busy} disabledReason={!app.region ? 'Draw a region first.' : undefined} />
      {transcript && <Rep id="r4" title="Transcript">“{transcript}”</Rep>}
      {request && <Rep id="r5" title="Request"><RecordView value={request} /></Rep>}
      {readback && (
        <Rep id="r34/r35" title="Read-back">
          {readback}{' '}
          <button className="link" onClick={() => api.speak(readback).then(setReadbackAudio)}>▶ replay</button>
          {readbackAudio && <audio src={readbackAudio} className="hidden" />}
        </Rep>
      )}
      <label className="check"><input type="checkbox" checked={app.speakBack} onChange={(e) => app.setSpeakBack(e.target.checked)} /> Speak the request back</label>
      {error && <div className="error">{error}</div>}
      {candidates.length > 0 && (
        <Rep id="r7" title="Candidates — pick one">
          <div className="gallery">
            {candidates.map((c) => (
              <button key={c.id} className={`thumb ${chosen === c.id ? 'chosen' : ''}`} onClick={() => setChosen(c.id)} onDoubleClick={() => { setChosen(c.id); }} title={c.name}>
                <ShapeSvg shapes={c.shapes} width="100%" height="100%" preserve="xMidYMid meet" />
              </button>
            ))}
          </div>
          <div className="row">
            <button className="primary" disabled={!chosen || !app.region} onClick={place}>Place in region</button>
            <button disabled={!request || !!app.busy} onClick={() => request && generate(request)}>↻ Regenerate</button>
          </div>
        </Rep>
      )}
    </div>
  );
}

// ---------- Process 3: voice → whole scene ----------

export function ScenePanel({ app }: { app: AppState }) {
  const [transcript, setTranscript] = useState('');                   // r13
  const [request, setRequest] = useState<SceneRequest | null>(null);  // r14
  const [error, setError] = useState<string | null>(null);

  const generate = async (req: SceneRequest) => {
    app.setBusy(`Composing scene “${req.theme}”… (this can take a minute)`);
    try {
      const recs = await api.generateScene(req);   // model_3 generate~ → r15
      app.setPrevScene(app.scene);
      app.setScene(recordsToScene(recs));          // tool translate → r16
      app.setSelected([]);
    } catch (e) { setError(errMsg(e)); } finally { app.setBusy(null); }
  };

  const onTranscript = async (t: string) => {
    setError(null); setTranscript(t); setRequest(null);
    app.setBusy('Understanding request…');
    try {
      const req = await api.extract('scene', t);   // model_2 extract
      setRequest(req);
      await generate(req);
    } catch (e) { setError(errMsg(e)); app.setBusy(null); }
  };

  return (
    <div className="panel">
      <h2>Generate a scene</h2>
      <p className="muted">Describe a whole scene. It replaces the canvas; then move, resize or delete objects directly.</p>
      <VoiceInput label="Speak scene" onTranscript={onTranscript} disabled={!!app.busy} />
      {transcript && <Rep id="r13" title="Transcript">“{transcript}”</Rep>}
      {request && <Rep id="r14" title="Request"><RecordView value={request} /></Rep>}
      {error && <div className="error">{error}</div>}
      <div className="row">
        {request && <button disabled={!!app.busy} onClick={() => generate(request)}>↻ Regenerate</button>}
        {app.prevScene && <button onClick={() => { app.setScene(app.prevScene!); app.setPrevScene(null); }}>⟲ Restore previous scene</button>}
      </div>
    </div>
  );
}

// ---------- Processes 4, 5, 6: voice → labelled layout → edit → render in a style ----------

export const LABEL_COLORS: Record<Label, string> = {
  sky: '#bfdbfe', ground: '#d6c3a1', grass: '#bbf7d0', water: '#7dd3fc', mountain: '#a8a29e', tree: '#4ade80', plant: '#86efac',
  building: '#cbd5e1', house: '#fca5a5', road: '#9ca3af', person: '#f9a8d4', animal: '#fdba74', vehicle: '#c4b5fd',
  furniture: '#d9b38c', cloud: '#f1f5f9', sun: '#fde047', object: '#e5e7eb',
};

export function LayoutPanel({ app }: { app: AppState }) {
  const [layoutTranscript, setLayoutTranscript] = useState('');                 // r18
  const [layoutRequest, setLayoutRequest] = useState<LayoutRequest | null>(null); // r19
  const [regionTranscript, setRegionTranscript] = useState('');                 // r25
  const [regionRequest, setRegionRequest] = useState<RegionRequest | null>(null); // r26
  const [style, setStyle] = useState<Style>('flat');                            // r31
  const [instructions, setInstructions] = useState<RegionInstruction[]>([]);   // r32
  const [error, setError] = useState<string | null>(null);

  const genLayout = async (req: LayoutRequest) => {
    app.setBusy(`Laying out “${req.theme}”…`);
    try {
      const recs = await api.generateLayout(req);   // model_3 generate~ → r20
      app.setLayout(recordsToLayout(recs));         // tool translate → r21 + r22
      app.setLayoutSelected([]); app.setView('layout');
    } catch (e) { setError(errMsg(e)); } finally { app.setBusy(null); }
  };

  // Process 4
  const onLayoutTranscript = async (t: string) => {
    setError(null); setLayoutTranscript(t); setLayoutRequest(null);
    app.setBusy('Understanding request…');
    try {
      const req = await api.extract('layout', t);   // model_2 extract
      setLayoutRequest(req);
      await genLayout(req);
    } catch (e) { setError(errMsg(e)); app.setBusy(null); }
  };

  // Process 5
  const onRegionTranscript = async (t: string) => {
    if (!app.layoutRegion) return;
    setError(null); setRegionTranscript(t); setRegionRequest(null);
    app.setBusy('Understanding region…');
    try {
      const ctx = app.layout.length ? `Existing regions: ${app.layout.map((r) => r.label).join(', ')}` : '';
      const req = await api.extract('region', t, ctx);           // model_2 extract
      setRegionRequest(req);
      const reg = requestToRegion(app.layoutRegion, req);       // tool translate → r27 + r28
      app.setLayout((l) => addRegion(l, reg));                   // tool compose → r29 + r30
      app.setLayoutRegion(null); app.setLayoutSelected([reg.id]); app.setTool('select');
    } catch (e) { setError(errMsg(e)); } finally { app.setBusy(null); }
  };

  // Process 6
  const render = async () => {
    const ins = composeRegionInstructions(app.layout, style);  // tool compose → r32*
    setInstructions(ins);
    setError(null);
    app.setBusy(`Rendering ${ins.length} regions in ${style} style… (this can take a minute)`);
    try {
      const recs = await api.generateRegions(ins);             // model_3 generate~ → r15_2
      app.setPrevScene(app.scene);
      app.setScene(recordsToScene(recs));                      // tool translate → r33
      app.setSelected([]); app.setView('scene'); app.setTool('select');
    } catch (e) { setError(errMsg(e)); } finally { app.setBusy(null); }
  };

  const backToLayout = () => {
    app.setLayout((l) => sceneToLayout(app.scene, l));         // tool translate → r29 + r30
    app.setView('layout');
  };

  const sel = app.layout.filter((r) => app.layoutSelected.includes(r.id));
  const updateSel = (patch: Partial<{ label: Label; description: string }>) =>
    app.setLayout((l) => l.map((r) => (app.layoutSelected.includes(r.id) ? { ...r, ...patch } : r)));

  return (
    <div className="panel">
      <h2>Layout</h2>
      <div className="row">
        <button className={app.view === 'layout' ? 'active' : ''} onClick={() => app.setView('layout')}>Layout view</button>
        <button className={app.view === 'scene' ? 'active' : ''} onClick={() => app.setView('scene')}>Scene view</button>
      </div>

      <section>
        <h3>1 · Describe the layout</h3>
        <VoiceInput label="Speak layout" onTranscript={onLayoutTranscript} disabled={!!app.busy} />
        {layoutTranscript && <Rep id="r18" title="Transcript">“{layoutTranscript}”</Rep>}
        {layoutRequest && (
          <Rep id="r19" title="Request">
            <RecordView value={layoutRequest} />
            <button disabled={!!app.busy} onClick={() => genLayout(layoutRequest)}>↻ Regenerate layout</button>
          </Rep>
        )}
      </section>

      <section>
        <h3>2 · Add or edit regions</h3>
        <div className="row">
          <button className={app.tool === 'region' ? 'active' : ''} onClick={() => { app.setTool('region'); app.setView('layout'); }}>▭ Draw region</button>
          <button className={app.tool === 'select' ? 'active' : ''} onClick={() => app.setTool('select')}>↖ Select / edit</button>
        </div>
        <VoiceInput label="Speak region" onTranscript={onRegionTranscript} disabled={!app.layoutRegion || !!app.busy} disabledReason={!app.layoutRegion ? 'Draw a region on the layout first.' : undefined} />
        {regionTranscript && <Rep id="r25" title="Transcript">“{regionTranscript}”</Rep>}
        {regionRequest && <Rep id="r26" title="Region request"><RecordView value={regionRequest} /></Rep>}
        {sel.length > 0 && (
          <Rep id="r30" title={`Edit ${sel.length} selected region${sel.length > 1 ? 's' : ''}`}>
            <select value={sel[0].label} onChange={(e) => updateSel({ label: e.target.value as Label })}>
              {LABELS.map((l) => <option key={l}>{l}</option>)}
            </select>
            {sel.length === 1 && <input value={sel[0].description} onChange={(e) => updateSel({ description: e.target.value })} placeholder="description" />}
            <button onClick={() => { app.setLayout((l) => l.filter((r) => !app.layoutSelected.includes(r.id))); app.setLayoutSelected([]); }}>Delete</button>
          </Rep>
        )}
        <div className="muted small">{app.layout.length} regions · drag to move · corner handle to resize · Delete key removes</div>
      </section>

      <section>
        <h3>3 · Render into a scene</h3>
        <Rep id="r31" title="Style">
          <div className="chips">
            {STYLES.map((s) => <button key={s} className={style === s ? 'active' : ''} onClick={() => setStyle(s)}>{s}</button>)}
          </div>
        </Rep>
        <div className="row">
          <button className="primary" disabled={!app.layout.length || !!app.busy} onClick={render}>Render scene</button>
          {app.view === 'scene' && app.scene.some((o) => o.regionId) && <button onClick={backToLayout}>Update layout from scene</button>}
        </div>
        {instructions.length > 0 && <div className="muted small">r32: {instructions.length} region instructions sent</div>}
        {app.prevScene && app.view === 'scene' && <button onClick={() => { app.setScene(app.prevScene!); app.setPrevScene(null); }}>⟲ Restore previous scene</button>}
      </section>
      {error && <div className="error">{error}</div>}
    </div>
  );
}

// ---------- Process 8: choose an arrange operation, select objects, compose ----------

export function ArrangePanel({ app }: { app: AppState }) {
  const [op, setOp] = useState<ArrangeOp | null>(null); // r37
  return (
    <div className="panel">
      <h2>Arrange</h2>
      <Rep id="r37" title="1 · Operation">
        <div className="chips">
          {ARRANGE_OPS.map((o) => <button key={o} className={op === o ? 'active' : ''} onClick={() => setOp(o)}>{o.replace(/-/g, ' ')}</button>)}
        </div>
      </Rep>
      <Rep id="r38" title="2 · Objects">
        {app.selected.length} selected <span className="muted small">(shift-click or drag a box on the canvas)</span>
        <div className="row">
          <button onClick={() => app.setSelected(app.scene.map((o) => o.id))}>Select all</button>
          <button onClick={() => app.setSelected([])}>Clear</button>
        </div>
      </Rep>
      <button className="primary" disabled={!op || !app.selected.length} onClick={() => op && app.setScene((s) => arrange(s, op, app.selected))}>3 · Apply</button>
    </div>
  );
}

// ---------- Process 2: library of visuals ----------

export function Library({ app }: { app: AppState }) {
  const [picked, setPicked] = useState<string | null>(null); // r10
  const v = app.library.find((x) => x.id === picked);
  return (
    <aside className="library">
      <h2>Library <span className="muted small">r9 · {app.library.length}</span></h2>
      <p className="muted small">Drag a visual onto the canvas.</p>
      <div className="gallery small-thumbs">
        {app.library.map((c) => (
          <div key={c.id} draggable className={`thumb ${picked === c.id ? 'chosen' : ''}`} title={c.name}
            onClick={() => setPicked(c.id)}
            onDragStart={(e) => { setPicked(c.id); e.dataTransfer.setData('text/visual-id', c.id); }}>
            <ShapeSvg shapes={c.shapes} width="100%" height="100%" preserve="xMidYMid meet" />
            <span className="thumb-name">{c.name}</span>
          </div>
        ))}
      </div>
      {v && (
        <div className="row">
          <button onClick={() => { app.setScene((s) => composeIntoScene(s, v, app.region ?? { x: 420, y: 230, w: 160, h: 160 })); app.setRegion(null); }}>Add {app.region ? 'to region' : 'to canvas'}</button>
          <button onClick={() => { app.setLibrary((l) => l.filter((x) => x.id !== v.id)); setPicked(null); }}>Remove</button>
        </div>
      )}
    </aside>
  );
}
