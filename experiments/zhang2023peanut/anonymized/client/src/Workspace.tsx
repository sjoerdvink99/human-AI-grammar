import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Annotation, Box, ConsistencyReport, Interval, Project, Proposal, Segment } from '../../shared/types';
import { filterByThreshold, iou, selectNextKeyframe } from '../../shared/tools';
import { api } from './api';
import { FrameCanvas } from './components/FrameCanvas';
import { Player } from './components/Player';
import { SegmentEditor } from './components/SegmentEditor';
import { Timeline } from './components/Timeline';
import { colorFor, fmtTime } from './colors';

type Tab = 'suggest' | 'manual' | 'segments' | 'train' | 'settings';
type Stage = 'extract' | 'assign' | 'evaluate';
const STAGES: { id: Stage; label: string }[] = [
  { id: 'extract', label: 'model_1 · detect regions' },
  { id: 'assign', label: 'model_2 · assign labels' },
  { id: 'evaluate', label: 'model_3 · score' },
];

export function Workspace({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState('');
  const [fi, setFi] = useState(0); // r4/r5: current keyframe index
  const [mode, setMode] = useState<'frame' | 'play'>('frame');
  const [tab, setTab] = useState<Tab>('suggest');
  const [stage, setStage] = useState<Stage | 'done' | null>(null);
  const [autoSuggest, setAutoSuggest] = useState(true);
  const [pickId, setPickId] = useState<string | null>(null); // r11
  const [pickLabel, setPickLabel] = useState(''); // r12
  const [manualLabel, setManualLabel] = useState(''); // r15
  const [manualBox, setManualBox] = useState<Box | null>(null); // r16
  const [trackChoice, setTrackChoice] = useState('auto');
  const [selectedTime, setSelectedTime] = useState(0); // r24
  const [selectedSegId, setSelectedSegId] = useState<string | null>(null);

  const reload = useCallback(() => api.get(projectId).then(setProject).catch((e) => setError(e.message)), [projectId]);
  useEffect(() => { reload(); }, [reload]);

  const frame = project?.frames.find((f) => f.index === fi) ?? project?.frames[0];
  const proposals = project?.proposals[fi] ?? [];
  const scored = proposals.length > 0 && proposals.every((p) => p.score != null);
  const suggestions = useMemo(() => { // r10*, minus proposals already accepted as annotations
    if (!project || !scored) return [];
    const used = new Set(project.annotations.map((a) => a.proposalId));
    return filterByThreshold(proposals, project.threshold).filter((p) => !used.has(p.id));
  }, [project, proposals, scored]);
  const frameAnnotations = project?.annotations.filter((a) => a.frameIndex === fi) ?? [];

  const goto = (i: number) => {
    setFi(i); setPickId(null); setManualBox(null); setStage(null); setTrackChoice('auto');
    const f = project?.frames.find((x) => x.index === i);
    if (f) setSelectedTime(f.time);
  };

  // process 1: [model_1 extract] -> [model_2 assign] -> [model_3 evaluate] -> [tool select]
  async function runSuggest(index = fi) {
    if (!project) return;
    setError(''); setPickId(null);
    try {
      setStage('extract');
      const extracted = await api.extract(project.id, index);
      if (extracted.length) {
        setStage('assign'); await api.assign(project.id, index);
        setStage('evaluate'); await api.evaluate(project.id, index);
      }
      setStage('done');
    } catch (e: any) {
      setError(e.message); setStage(null);
    }
    await reload();
  }

  // process 1: [tool select] -> r4 + r5
  function nextKeyframe() {
    if (!project) return;
    const next = selectNextKeyframe(project.frames, project.annotations, fi);
    if (next == null) { setError('Every frame is annotated.'); return; }
    goto(next);
    if (autoSuggest && !(project.proposals[next]?.length)) runSuggest(next);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!project || (e.target as HTMLElement).closest('input,select,textarea')) return;
      if (e.key === 'ArrowRight') goto(Math.min(project.frames.length - 1, fi + 1));
      if (e.key === 'ArrowLeft') goto(Math.max(0, fi - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!project) return <div className="home">{error ? <div className="error">{error}</div> : 'Loading…'}</div>;
  if (!frame) return <div className="home">This project has no frames. <button onClick={onClose}>Back</button></div>;

  const picked = suggestions.find((p) => p.id === pickId) ?? null;
  const tracks = [...new Set(project.annotations.map((a) => a.trackId))].map((t) => {
    const anns = project.annotations.filter((a) => a.trackId === t).sort((a, b) => a.time - b.time);
    return { id: t, label: anns[anns.length - 1].label, count: anns.length, anns };
  });

  /** default track for a new annotation: the same-label track whose nearest keyframe overlaps most */
  function autoTrack(box: Box, label: string): string | undefined {
    let best: { id: string; s: number } | undefined;
    for (const t of tracks) {
      if (t.label !== label || t.anns.some((a) => a.frameIndex === fi)) continue;
      const near = t.anns.reduce((b, a) => (Math.abs(a.time - frame!.time) < Math.abs(b.time - frame!.time) ? a : b));
      const s = iou(near.box, box) - Math.abs(near.time - frame!.time) * 0.01;
      if (iou(near.box, box) > 0.1 && (!best || s > best.s)) best = { id: t.id, s };
    }
    return best?.id;
  }
  const resolveTrack = (box: Box, label: string) => (trackChoice === 'auto' ? autoTrack(box, label) : trackChoice === 'new' ? undefined : trackChoice);

  // processes 1 & 2: [human compose] -> r13 -> [tool compose] -> r14*
  async function compose(a: Partial<Annotation>) {
    setError('');
    try {
      await api.addAnnotation(project!.id, { ...a, frameIndex: fi, trackId: resolveTrack(a.box!, a.label!) });
      setPickId(null); setManualBox(null); setTrackChoice('auto');
      await reload();
    } catch (e: any) { setError(e.message); }
  }

  const commitSegments = async (next: Segment[]) => { setProject({ ...project, segments: await api.putSegments(project.id, next) }); };
  const aspect = project.width && project.height ? project.width / project.height : 16 / 9;

  const trackPicker = (box: Box | null, label: string) => {
    const auto = box && label ? autoTrack(box, label) : undefined;
    return (
      <label>Track
        <select value={trackChoice} onChange={(e) => setTrackChoice(e.target.value)}>
          <option value="auto">Auto ({auto ? `continue ${auto.slice(-4)}` : 'new track'})</option>
          <option value="new">New track</option>
          {tracks.map((t) => <option key={t.id} value={t.id}>{t.label} · {t.id.slice(-4)} ({t.count} keyframes)</option>)}
        </select>
      </label>
    );
  };

  return (
    <div className="workspace">
      <header>
        <button className="ghost" onClick={onClose}>← Projects</button>
        <strong>{project.name}</strong>
        <span className="muted">{project.frames.length} frames @ {project.fps.toFixed(2)} fps · {fmtTime(project.duration)} · {project.annotations.length} annotations · {project.segments.length} segments</span>
        <span style={{ flex: 1 }} />
        <a className="button" href={`/api/projects/${project.id}/export`}>Export JSON</a>
      </header>

      {/* left: frame collection r2* */}
      <aside className="strip">
        {project.frames.map((f) => {
          const n = project.annotations.filter((a) => a.frameIndex === f.index).length;
          return (
            <button key={f.index} className={`thumb ${f.index === fi ? 'active' : ''}`} onClick={() => goto(f.index)}>
              <img src={f.url} alt="" loading="lazy" />
              <span className="mono">{fmtTime(f.time)}</span>
              {n > 0 && <span className="badge">{n}</span>}
              {!!project.proposals[f.index]?.length && <span className="badge ai">AI</span>}
              {project.clips[f.index]?.features.speechLikely && <span className="badge audio" title="speech-like audio">♪</span>}
            </button>
          );
        })}
      </aside>

      <main className="center">
        <div className="row">
          <div className="seg-toggle">
            <button className={mode === 'frame' ? 'on' : ''} onClick={() => setMode('frame')}>Keyframe</button>
            <button className={mode === 'play' ? 'on' : ''} onClick={() => setMode('play')}>Playback</button>
          </div>
          {mode === 'frame' && <>
            <button onClick={() => goto(Math.max(0, fi - 1))}>◀</button>
            <span className="mono">frame {fi} · {fmtTime(frame.time)}</span>
            <button onClick={() => goto(Math.min(project.frames.length - 1, fi + 1))}>▶</button>
            <button className="primary" onClick={nextKeyframe} title="tool select: next un-annotated shot start or every 5th frame">Next keyframe ⇥</button>
            <AudioChip clip={project.clips.find((c) => c.index === fi)} />
          </>}
        </div>
        {mode === 'frame' ? (
          <FrameCanvas
            src={frame.url}
            aspect={aspect}
            suggestions={tab === 'suggest' ? suggestions : []}
            annotations={frameAnnotations}
            pickedId={pickId}
            onPick={(p) => { setPickId(p.id); setPickLabel(p.label ?? project.labelSchema[0]); }}
            drawMode={tab === 'manual'}
            drawn={tab === 'manual' ? manualBox : null}
            onDraw={setManualBox}
          />
        ) : (
          <Player frames={project.frames} clips={project.clips} segments={project.segments} duration={project.duration} aspect={aspect}
            time={selectedTime} onTime={setSelectedTime} />
        )}
        {error && <div className="error" onClick={() => setError('')}>{error}</div>}
      </main>

      <aside className="panel">
        <nav className="tabs">
          {([['suggest', 'AI suggest'], ['manual', 'Manual'], ['segments', 'Segments'], ['train', 'Train'], ['settings', 'Settings']] as [Tab, string][]).map(([id, l]) => (
            <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{l}</button>
          ))}
        </nav>

        {tab === 'suggest' && (
          <section>
            <div className="row">
              <button className="primary" disabled={!!stage && stage !== 'done'} onClick={() => runSuggest()}>{proposals.length ? 'Regenerate suggestions' : 'Suggest annotations'}</button>
              <label className="small"><input type="checkbox" checked={autoSuggest} onChange={(e) => setAutoSuggest(e.target.checked)} /> auto on next keyframe</label>
            </div>
            <ol className="stages">
              {STAGES.map((s, i) => {
                const idx = STAGES.findIndex((x) => x.id === stage);
                const state = stage === 'done' || (stage === null && scored) ? 'done' : idx === i ? 'running' : idx > i ? 'done' : 'todo';
                return <li key={s.id} className={state}>{state === 'running' && <span className="spinner" />}{s.label}</li>;
              })}
              <li className={scored ? 'done' : 'todo'}>tool · keep score ≥ {Math.round(project.threshold * 100)}%</li>
            </ol>
            {stage === 'done' && !proposals.length && <p className="muted">No regions detected on this frame. Use Manual.</p>}
            {scored && (
              <>
                <p className="muted small">{suggestions.length} of {proposals.length} proposals pass the threshold. Click one on the frame or in the list.</p>
                <ul className="suggestions">
                  {suggestions.map((p) => (
                    <li key={p.id} className={pickId === p.id ? 'picked' : ''} onClick={() => { setPickId(p.id); setPickLabel(p.label ?? ''); }}>
                      <span className="dot" style={{ background: colorFor(p.label ?? '') }} />
                      <span><strong>{p.label}</strong> <span className="muted small">({p.detectorClass})</span><br /><span className="muted small">{p.rationale}</span></span>
                      <ScoreBar v={p.score ?? 0} />
                    </li>
                  ))}
                </ul>
              </>
            )}
            {picked && (
              <div className="card compose">
                <strong>Compose annotation</strong>
                <div className="chips">
                  {[...new Set([...suggestions.map((s) => s.label!), ...project.labelSchema])].map((l) => (
                    <button key={l} className={`chip ${pickLabel === l ? 'on' : ''}`} style={{ borderColor: colorFor(l) }} onClick={() => setPickLabel(l)}>{l}</button>
                  ))}
                </div>
                {trackPicker(picked.box, pickLabel)}
                <button className="primary" onClick={() => compose({ box: picked.box, label: pickLabel, source: 'suggestion', proposalId: picked.id })}>Accept as annotation</button>
              </div>
            )}
            <FrameAnnotations anns={frameAnnotations} onDelete={async (id) => { await api.deleteAnnotation(project.id, id); reload(); }} />
          </section>
        )}

        {tab === 'manual' && (
          <section>
            <p className="muted small">Choose a label, then drag a box on the frame.</p>
            <label>Label
              <select value={manualLabel} onChange={(e) => setManualLabel(e.target.value)}>
                <option value="">— choose —</option>
                {project.labelSchema.map((l) => <option key={l}>{l}</option>)}
              </select>
            </label>
            <div className="muted small">Box: {manualBox ? `x ${manualBox.x.toFixed(2)} y ${manualBox.y.toFixed(2)} w ${manualBox.w.toFixed(2)} h ${manualBox.h.toFixed(2)}` : 'not drawn'}</div>
            {trackPicker(manualBox, manualLabel)}
            <button className="primary" disabled={!manualLabel || !manualBox} onClick={() => compose({ box: manualBox!, label: manualLabel, source: 'manual' })}>Add annotation</button>
            <FrameAnnotations anns={frameAnnotations} onDelete={async (id) => { await api.deleteAnnotation(project.id, id); reload(); }} />
          </section>
        )}

        {tab === 'segments' && (
          <SegmentsPanel project={project} fi={fi} onChanged={reload} onSelectTime={setSelectedTime} onError={setError} />
        )}

        {tab === 'train' && <TrainPanel project={project} onChanged={reload} onError={setError} />}

        {tab === 'settings' && <SettingsPanel project={project} onSaved={setProject} onError={setError} />}
      </aside>

      <footer>
        <Timeline
          duration={project.duration} frames={project.frames} segments={project.segments} annotations={project.annotations}
          selectedTime={selectedTime} currentTime={frame.time} selectedSegId={selectedSegId}
          onSelectTime={(t) => {
            setSelectedTime(t);
            if (mode === 'frame') { const f = project.frames.reduce((b, x) => (Math.abs(x.time - t) < Math.abs(b.time - t) ? x : b)); if (f.index !== fi) goto(f.index); setSelectedTime(t); }
          }}
          onSelectSegment={setSelectedSegId}
          onResize={(id, start, end) => commitSegments(project.segments.map((s) => (s.id === id ? { ...s, start, end, source: 'edited' } : s))).catch((e) => setError(e.message))}
        />
        <SegmentEditor segments={project.segments} selectedId={selectedSegId} time={selectedTime} labels={project.labelSchema}
          duration={project.duration} onSelect={setSelectedSegId} onCommit={commitSegments} />
      </footer>
    </div>
  );
}

function ScoreBar({ v }: { v: number }) {
  return <span className="scorebar" title={`${(v * 100).toFixed(0)}%`}><span style={{ width: `${v * 100}%` }} /><em>{Math.round(v * 100)}%</em></span>;
}

function AudioChip({ clip }: { clip?: Project['clips'][number] }) {
  if (!clip) return null;
  return (
    <span className="audio-chip" title={`RMS ${clip.features.rms.toFixed(3)}, ZCR ${clip.features.zcr.toFixed(3)}`}>
      <span className="meter"><span style={{ width: `${Math.min(1, clip.features.rms * 8) * 100}%` }} /></span>
      {clip.features.speechLikely ? 'speech-like' : 'no speech'}
      <button className="ghost small" onClick={() => new Audio(clip.url).play()}>▶ clip</button>
    </span>
  );
}

function FrameAnnotations({ anns, onDelete }: { anns: Annotation[]; onDelete: (id: string) => void }) {
  if (!anns.length) return null;
  return (
    <div className="frame-anns">
      <strong className="small">Annotations on this frame</strong>
      <ul>{anns.map((a) => (
        <li key={a.id}><span className="dot" style={{ background: colorFor(a.label) }} />{a.label} <span className="muted small">track {a.trackId.slice(-4)} · {a.source}</span>
          <button className="ghost small" onClick={() => onDelete(a.id)}>✕</button></li>
      ))}</ul>
    </div>
  );
}

// processes 3 and 4
function SegmentsPanel({ project, fi, onChanged, onSelectTime, onError }: { project: Project; fi: number; onChanged: () => void; onSelectTime: (t: number) => void; onError: (e: string) => void }) {
  const [maxGap, setMaxGap] = useState(5);
  const [result, setResult] = useState<{ expandedCount: number; interpolatedCount: number; report: ConsistencyReport; intervals: Interval[] } | null>(null);
  const sorted = [...project.annotations].sort((a, b) => Math.abs(a.frameIndex - fi) - Math.abs(b.frameIndex - fi));
  const [annId, setAnnId] = useState(sorted[0]?.id ?? '');
  const [shot, setShot] = useState(0.12);
  const [silence, setSilence] = useState(false);
  const [proposal, setProposal] = useState<Segment | null>(null); // r21

  useEffect(() => { if (!project.annotations.some((a) => a.id === annId)) setAnnId(sorted[0]?.id ?? ''); }, [project.annotations.length, fi]);

  return (
    <section>
      <h3>Build segments from tracks</h3>
      <p className="muted small">Interpolates every track between its keyframes, checks consistency, and turns the valid spans into segments (replaces earlier track-built segments).</p>
      <div className="row">
        <label>Max gap (s) <input type="number" min={0.5} step={0.5} value={maxGap} onChange={(e) => setMaxGap(Number(e.target.value))} /></label>
        <button className="primary" disabled={!project.annotations.length} onClick={async () => {
          try { const r = await api.buildSegments(project.id, maxGap); setResult(r); onChanged(); } catch (e: any) { onError(e.message); }
        }}>Build</button>
      </div>
      {result && (
        <div className="card">
          <div className="row"><span className={`verdict ${result.report.verdict}`}>{result.report.verdict}</span>
            <span className="small muted">{result.expandedCount} frame boxes ({result.interpolatedCount} interpolated) · {result.intervals.length} valid interval(s)</span></div>
          <ul className="issues">{result.report.issues.map((i, k) => (
            <li key={k} className={i.severity} onClick={() => onSelectTime(i.from)}>{i.message} <span className="mono muted">{fmtTime(i.from)}</span></li>
          ))}</ul>
        </div>
      )}

      <h3>Propagate one annotation</h3>
      <p className="muted small">Extends a single annotation until the shot changes (and optionally until the audio goes quiet). Review before it is added.</p>
      <label>Annotation
        <select value={annId} onChange={(e) => { setAnnId(e.target.value); setProposal(null); }}>
          {sorted.map((a) => <option key={a.id} value={a.id}>{a.label} @ {fmtTime(a.time)} · track {a.trackId.slice(-4)}</option>)}
        </select>
      </label>
      <div className="row wrap">
        <label>Shot threshold <input type="number" min={0.01} max={1} step={0.01} value={shot} onChange={(e) => setShot(Number(e.target.value))} /></label>
        <label className="small"><input type="checkbox" checked={silence} onChange={(e) => setSilence(e.target.checked)} /> stop at silence</label>
        <button disabled={!annId} onClick={async () => {
          try { const s = await api.propagate(project.id, { annotationId: annId, shotThreshold: shot, stopAtSilence: silence, maxSeconds: 60 }); setProposal(s); onSelectTime(s.start); } catch (e: any) { onError(e.message); }
        }}>Propose segment</button>
      </div>
      {proposal && (
        <div className="card compose">
          <div><span className="dot" style={{ background: colorFor(proposal.label) }} /><strong>{proposal.label}</strong> <span className="mono">{fmtTime(proposal.start)}–{fmtTime(proposal.end)}</span> <span className="muted small">({(proposal.end - proposal.start).toFixed(1)}s)</span></div>
          <PreviewStrip project={project} seg={proposal} />
          <div className="row">
            <button className="primary" onClick={async () => { try { await api.addSegment(project.id, proposal); setProposal(null); onChanged(); } catch (e: any) { onError(e.message); } }}>Accept</button>
            <button className="danger" onClick={() => setProposal(null)}>Reject</button>
          </div>
        </div>
      )}
    </section>
  );
}

function PreviewStrip({ project, seg }: { project: Project; seg: Segment }) {
  const inside = project.frames.filter((f) => f.time >= seg.start && f.time < seg.end);
  const step = Math.max(1, Math.ceil(inside.length / 6));
  return <div className="preview-strip">{inside.filter((_, i) => i % step === 0).map((f) => <img key={f.index} src={f.url} alt="" title={fmtTime(f.time)} />)}</div>;
}

// process 7
function TrainPanel({ project, onChanged, onError }: { project: Project; onChanged: () => void; onError: (e: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ positives: number; negatives: number } | null>(null);
  const w = project.scorer;
  return (
    <section>
      <h3>Retrain the scorer (model_3)</h3>
      <p className="muted small">Uses your annotations as ground truth: scored proposals on annotated frames that match an annotation (same label, IoU ≥ 0.5) are positives, the rest negatives. Learns a calibration of model_3's raw score per label.</p>
      <button className="primary" disabled={busy} onClick={async () => {
        setBusy(true);
        try { const r = await api.train(project.id); setLast(r); onChanged(); } catch (e: any) { onError(e.message); } finally { setBusy(false); }
      }}>{busy ? 'Training…' : 'Train'}</button>
      {last && <p className="small">{last.positives} positive / {last.negatives} negative examples</p>}
      <table className="weights">
        <thead><tr><th>label</th><th>a</th><th>b</th><th>n</th></tr></thead>
        <tbody>
          <tr><td>global</td><td>{w.global.a.toFixed(2)}</td><td>{w.global.b.toFixed(2)}</td><td>{w.examples}</td></tr>
          {Object.entries(w.perLabel).map(([l, v]) => <tr key={l}><td><span className="dot" style={{ background: colorFor(l) }} />{l}</td><td>{v.a.toFixed(2)}</td><td>{v.b.toFixed(2)}</td><td>{v.n}</td></tr>)}
        </tbody>
      </table>
      <p className="muted small">{w.trainedAt ? `Trained ${new Date(w.trainedAt).toLocaleString()} · training accuracy ${((w.accuracy ?? 0) * 100).toFixed(0)}%` : 'Not trained yet (identity calibration).'}</p>
    </section>
  );
}

function SettingsPanel({ project, onSaved, onError }: { project: Project; onSaved: (p: Project) => void; onError: (e: string) => void }) {
  const [labels, setLabels] = useState(project.labelSchema.join('\n'));
  const [threshold, setThreshold] = useState(project.threshold);
  return (
    <section>
      <label>Label schema (one per line)<textarea rows={8} value={labels} onChange={(e) => setLabels(e.target.value)} /></label>
      <label>Suggestion threshold {Math.round(threshold * 100)}%<input type="range" min={0} max={1} step={0.05} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} /></label>
      <button className="primary" onClick={async () => {
        try { onSaved(await api.patch(project.id, { labelSchema: labels.split('\n'), threshold })); } catch (e: any) { onError(e.message); }
      }}>Save settings</button>
    </section>
  );
}
