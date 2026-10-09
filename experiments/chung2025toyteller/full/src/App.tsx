import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActionVector, topActions } from '../shared/actions.ts';
import { frameAt, locateFrame, overwriteTrack, segmentOffsets, totalFrames } from '../shared/tools.ts';
import { CharId, CHAR_IDS, FPS, Point, Portrait, SceneMotion, Segment, Setting, Story, UserMotion, other } from '../shared/types.ts';
import { SettingPage } from './components/SettingPage.tsx';
import { Stage } from './components/Stage.tsx';
import { Timeline } from './components/Timeline.tsx';
import { TextAnalysis, analyzeSentence, directManipulation, motionFromText, narrateMotion, sentenceFirst, textGuidedManual } from './pipelines.ts';
import { RecordingResult, useRecorder } from './recorder.ts';

const DEFAULT_SETTING: Setting = {
  title: '',
  scene: '',
  characters: {
    A: { id: 'A', name: 'Pip', description: '', color: '#e07a5f' },
    B: { id: 'B', name: 'Moss', description: '', color: '#3d85c6' },
  },
};
const DEFAULT_START: Record<CharId, Point> = { A: { x: 0.3, y: 0.55 }, B: { x: 0.7, y: 0.55 } };
const MAX_TAKE_FRAMES = 8 * FPS;

function usePersistent<T>(key: string, init: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(key);
      return s ? (JSON.parse(s) as T) : init;
    } catch {
      return init;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* quota exceeded: keep in memory only */
    }
  }, [key, v]);
  return [v, setV] as const;
}

const uid = () => Math.random().toString(36).slice(2, 10);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function ActionBars({ action, setting, active }: { action: ActionVector; setting: Setting; active?: CharId }) {
  return (
    <div className="action-bars">
      {topActions(action, 4).map((a) => (
        <div key={a.name} className="bar-row">
          <span className="bar-label">{a.name}</span>
          <span className="bar"><span style={{ width: `${Math.round(a.weight * 100)}%` }} /></span>
          <span className="bar-val">{a.weight.toFixed(2)}</span>
        </div>
      ))}
      {active && <div className="muted">initiator: <b style={{ color: setting.characters[active].color }}>{setting.characters[active].name}</b></div>}
    </div>
  );
}

/** A pending story sentence written before motion exists (processes 5–7). */
interface Pending {
  sentence: string;
  analysis?: TextAnalysis & { forSentence: string };
  motion?: SceneMotion;
  motionKind?: 'generated' | 'combined';
  step?: string;
  actOut?: boolean;
}

/** A recorded take of user_motion awaiting AI completion (processes 3 and 7). */
interface Take {
  user: UserMotion;
  start: Record<CharId, Point>;
  secondPass: boolean;
}

export default function App() {
  const [page, setPage] = usePersistent<'setting' | 'playground'>('sx.page', 'setting');
  const [setting, setSetting] = usePersistent<Setting>('sx.setting', DEFAULT_SETTING);
  const [portraits, setPortraits] = usePersistent<Portrait[]>('sx.portraits', []);
  const [story, setStory] = usePersistent<Story>('sx.story', { segments: [] });
  const storyRef = useRef(story);
  storyRef.current = story;
  const settingRef = useRef(setting);
  settingRef.current = setting;

  const [mode, setMode] = useState<'record' | 'revise'>('record');
  const [take, setTake] = useState<Take | null>(null);
  const [takeStep, setTakeStep] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [direction, setDirection] = useState('');
  const [busySegs, setBusySegs] = useState<Record<string, string>>({});
  const [cursor, setCursor] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [previewFrame, setPreviewFrame] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [recGen, setRecGen] = useState(0);

  const total = totalFrames(story);
  const endPos: Record<CharId, Point> = useMemo(() => {
    const last = story.segments[story.segments.length - 1];
    if (!last) return DEFAULT_START;
    return { A: last.motion.A[last.motion.A.length - 1], B: last.motion.B[last.motion.B.length - 1] };
  }, [story]);

  // ── Recording context: what the next finished recording is for ──
  const recCtx = useRef<{ kind: 'take' | 'pass2' | 'revise'; seg?: number; local?: number }>({ kind: 'take' });

  const onRecorded = useCallback(
    (r: RecordingResult) => {
      const ctx = recCtx.current;
      setRecGen((g) => g + 1);
      if (!r.dragged.length) return;
      if (ctx.kind === 'revise' && ctx.seg !== undefined && ctx.local !== undefined) {
        // process 9: [human modify] scene_motion_1 → scene_motion_2 (sentence unchanged)
        const { seg, local } = ctx;
        setStory((s) => {
          const segs = [...s.segments];
          let motion = segs[seg].motion;
          for (const c of r.dragged) motion = overwriteTrack(motion, c, local + (r.from[c] ?? 0), r.tracks[c].slice(r.from[c] ?? 0));
          segs[seg] = { ...segs[seg], motion };
          return { segments: segs };
        });
        return;
      }
      const user: UserMotion = {};
      for (const c of r.dragged) user[c] = r.tracks[c];
      if (ctx.kind === 'pass2') {
        setTake((t) => (t ? { ...t, user: { ...t.user, ...user }, secondPass: false } : t));
      } else {
        setTake({ user, start: { A: r.tracks.A[0], B: r.tracks.B[0] }, secondPass: false });
      }
    },
    [setStory],
  );
  const rec = useRecorder(onRecorded);

  // ── Arm the recorder when the stage should accept drags ──
  const loc = cursor !== null ? locateFrame(story, cursor) : null;
  const armKey = (() => {
    if (page !== 'playground' || playing || takeStep) return 'off';
    if (take) return take.secondPass ? 'pass2' : 'off';
    if (mode === 'revise') return loc && !pending ? `revise:${loc.seg}:${loc.local}:${recGen}` : 'off';
    if (pending && !pending.actOut) return 'off';
    if (pending?.actOut && pending.step) return 'off';
    return `take:${story.segments.length}:${recGen}`;
  })();
  useEffect(() => {
    if (rec.recording) return;
    if (armKey === 'off') return rec.disarm();
    if (armKey === 'pass2' && take) {
      recCtx.current = { kind: 'pass2' };
      rec.arm({ start: take.start, fixed: take.user, maxFrames: MAX_TAKE_FRAMES });
    } else if (armKey.startsWith('revise') && loc) {
      const seg = storyRef.current.segments[loc.seg];
      recCtx.current = { kind: 'revise', seg: loc.seg, local: loc.local };
      rec.arm({
        start: { A: seg.motion.A[loc.local], B: seg.motion.B[loc.local] },
        fixed: { A: seg.motion.A.slice(loc.local), B: seg.motion.B.slice(loc.local) },
        maxFrames: seg.motion.A.length - loc.local,
      });
    } else if (armKey.startsWith('take')) {
      recCtx.current = { kind: 'take' };
      rec.arm({ start: endPos, maxFrames: MAX_TAKE_FRAMES });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armKey]);

  // ── process 11: [tool execute] playback ──
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setCursor((c) => {
        const next = (c ?? -1) + 1;
        if (next >= totalFrames(storyRef.current)) {
          setPlaying(false);
          return Math.max(0, totalFrames(storyRef.current) - 1);
        }
        return next;
      });
    }, 1000 / FPS);
    return () => window.clearInterval(id);
  }, [playing]);

  // Loop preview of generated_motion / combined_motion before it is committed.
  useEffect(() => {
    if (!pending?.motion) return;
    setPreviewFrame(0);
    const n = pending.motion.A.length;
    const id = window.setInterval(() => setPreviewFrame((f) => (f + 1) % (n + 8)), 1000 / FPS);
    return () => window.clearInterval(id);
  }, [pending?.motion]);

  // ── process 4 (and 10): narrate a recorded segment ──
  const narrateSegment = useCallback(
    async (segId: string) => {
      const s = storyRef.current;
      const idx = s.segments.findIndex((g) => g.id === segId);
      if (idx < 0) return;
      setBusySegs((b) => ({ ...b, [segId]: 'starting…' }));
      try {
        const r = await narrateMotion(settingRef.current, s, idx, s.segments[idx].motion, (step) => setBusySegs((b) => ({ ...b, [segId]: step })));
        setStory((st) => ({
          segments: st.segments.map((g) => (g.id === segId ? { ...g, sentence: r.sentence, action: r.action, active: r.active } : g)),
        }));
      } catch (e) {
        setError(`Sentence generation failed: ${msg(e)}`);
      } finally {
        setBusySegs((b) => {
          const { [segId]: _, ...rest } = b;
          return rest;
        });
      }
    },
    [setStory],
  );

  // ── process 3: complete a take with AI, then process 4 automatically ──
  const completeTake = async () => {
    if (!take) return;
    setError(null);
    try {
      if (pending?.actOut && pending.analysis) {
        // process 7: text-guided manual control → combined_motion_1
        setTakeStep('starting…');
        const motion = await textGuidedManual(pending.analysis, take.user, take.start, setTakeStep);
        setPending((p) => (p ? { ...p, motion, motionKind: 'combined', actOut: false } : p));
        setTake(null);
      } else {
        setTakeStep('starting…');
        const r = await directManipulation(take.user, take.start, setTakeStep);
        const seg: Segment = { id: uid(), motion: r.motion, sentence: '', sentenceHistory: [], action: r.action, active: r.active, source: 'motion-first' };
        const next = { segments: [...storyRef.current.segments, seg] };
        storyRef.current = next;
        setStory(next);
        setTake(null);
        void narrateSegment(seg.id);
      }
    } catch (e) {
      setError(`Motion completion failed: ${msg(e)}`);
    } finally {
      setTakeStep(null);
    }
  };

  // ── processes 5 + 6 ──
  const runAnalysis = async (sentence: string) => {
    setError(null);
    setPending({ sentence, step: 'starting…' });
    try {
      const step = (s: string) => setPending((p) => (p ? { ...p, step: s } : p));
      const analysis = await analyzeSentence(settingRef.current, sentence, step);
      setPending((p) => (p ? { ...p, analysis: { ...analysis, forSentence: sentence } } : p));
      const motion = await motionFromText(analysis, endPos, step);
      setPending((p) => (p ? { ...p, motion, motionKind: 'generated', step: undefined } : p));
    } catch (e) {
      setError(`Text-to-motion failed: ${msg(e)}`);
      setPending((p) => (p ? { ...p, step: undefined } : p));
    }
  };

  const regenerateMotion = async () => {
    if (!pending?.analysis) return;
    const analysis = pending.analysis;
    setPending({ ...pending, motion: undefined, step: 'starting…', actOut: false });
    try {
      const motion = await motionFromText(analysis, endPos, (s) => setPending((p) => (p ? { ...p, step: s } : p)));
      setPending((p) => (p ? { ...p, motion, motionKind: 'generated', step: undefined } : p));
    } catch (e) {
      setError(`Motion generation failed: ${msg(e)}`);
      setPending((p) => (p ? { ...p, step: undefined } : p));
    }
  };

  const writeNextSentence = async () => {
    setError(null);
    setPending({ sentence: '', step: 'starting…' });
    try {
      const sentence = await sentenceFirst(settingRef.current, storyRef.current, direction, (s) => setPending((p) => (p ? { ...p, step: s } : p)));
      // process 6 is triggered as soon as a story sentence is available
      await runAnalysis(sentence);
    } catch (e) {
      setError(`Sentence generation failed: ${msg(e)}`);
      setPending((p) => (p ? { ...p, step: undefined } : p));
    }
  };

  const commitPending = () => {
    if (!pending?.motion || !pending.analysis) return;
    const seg: Segment = {
      id: uid(),
      motion: pending.motion,
      sentence: pending.sentence,
      sentenceHistory: [],
      action: pending.analysis.action,
      active: pending.analysis.active,
      source: 'text-first',
    };
    setStory((s) => ({ segments: [...s.segments, seg] }));
    setPending(null);
    setDirection('');
  };

  // ── process 8 / 10 ──
  const editSentence = (i: number, text: string) =>
    setStory((s) => ({
      segments: s.segments.map((g, j) => (j === i ? { ...g, sentence: text.trim(), sentenceHistory: g.sentence ? [...g.sentenceHistory, g.sentence] : g.sentenceHistory } : g)),
    }));
  const deleteSentence = (i: number) => editSentence(i, '');

  // ── What the stage shows ──
  let positions: Record<CharId, Point> = endPos;
  let trails: Partial<Record<CharId, SceneMotion[CharId]>> | undefined;
  let caption: string | undefined;
  let badge: string | undefined;
  const playFrame = cursor !== null && (playing || mode === 'revise') ? frameAt(story, cursor) : null;
  if (rec.live) {
    positions = rec.live;
    badge = rec.recording ? '● recording' : mode === 'revise' ? 'drag to overwrite from this frame' : 'drag a character to record';
    if (take) trails = take.user;
    if (mode === 'revise' && loc) trails = story.segments[loc.seg].motion;
    if (pending?.actOut) caption = pending.sentence;
  } else if (pending?.motion) {
    const n = pending.motion.A.length;
    const f = Math.min(previewFrame, n - 1);
    positions = { A: pending.motion.A[f], B: pending.motion.B[f] };
    trails = pending.motion;
    caption = pending.sentence;
    badge = `preview · ${pending.motionKind === 'combined' ? 'combined' : 'generated'} motion`;
  } else if (playFrame) {
    positions = { A: playFrame.A, B: playFrame.B };
    caption = playFrame.sentence;
    badge = playing ? '▶ playing' : undefined;
  } else if (take) {
    positions = take.start;
    trails = take.user;
  }

  if (page === 'setting')
    return (
      <div className="app">
        <Header page={page} setPage={setPage} />
        <SettingPage
          setting={setting}
          portraits={portraits}
          onSetting={setSetting}
          onPortraits={setPortraits}
          onStart={() => setPage('playground')}
          onReset={() => {
            setSetting(DEFAULT_SETTING);
            setPortraits([]);
            setStory({ segments: [] });
            setPending(null);
            setTake(null);
            setCursor(null);
          }}
        />
      </div>
    );

  const offsets = segmentOffsets(story);
  const draftSentence = pending?.sentence ?? '';
  const analysisStale = pending?.analysis && pending.analysis.forSentence !== pending.sentence;

  return (
    <div className="app">
      <Header page={page} setPage={setPage} />
      <main className="playground">
        <div className="left">
          <div className="toolbar">
            <div className="segmented">
              <button className={mode === 'record' ? 'on' : ''} onClick={() => { setMode('record'); setCursor(null); setPlaying(false); }}>● Record</button>
              <button
                className={mode === 'revise' ? 'on' : ''}
                disabled={!story.segments.length}
                onClick={() => { setMode('revise'); setPlaying(false); setCursor((c) => c ?? 0); }}
                title="process 9: overwrite recorded motion"
              >✎ Revise motion</button>
            </div>
            <button
              onClick={() => {
                if (playing) return setPlaying(false);
                setCursor((c) => (c === null || c >= total - 1 ? -1 : c));
                setPlaying(true);
              }}
              disabled={!total || !!pending?.motion || !!take}
              title="process 11: [tool execute] playback"
            >{playing ? '❚❚ Pause' : '▶ Play story'}</button>
            <input
              type="range"
              className="scrubber"
              min={0}
              max={Math.max(0, total - 1)}
              value={cursor ?? Math.max(0, total - 1)}
              disabled={!total}
              onChange={(e) => {
                setPlaying(false);
                setCursor(Number(e.target.value));
                if (mode === 'record') setMode('revise');
              }}
            />
            <span className="muted">{cursor !== null ? `${((cursor + 1) / FPS).toFixed(1)}` : (total / FPS).toFixed(1)} / {(total / FPS).toFixed(1)} s</span>
          </div>

          <Stage
            setting={setting}
            portraits={portraits}
            positions={positions}
            trails={trails}
            caption={caption}
            badge={badge}
            interactive={rec.armed}
            onDragStart={rec.dragStart}
            onDragMove={rec.dragMove}
            onDragEnd={rec.dragEnd}
          />

          {error && <div className="error" onClick={() => setError(null)}>{error} <span className="muted">(click to dismiss)</span></div>}

          <Timeline
            story={story}
            setting={setting}
            currentSeg={playFrame ? playFrame.seg : loc ? loc.seg : null}
            busy={busySegs}
            onSelect={(i) => { setPlaying(false); setCursor(offsets[i]); setMode('revise'); }}
            onEdit={editSentence}
            onDeleteSentence={deleteSentence}
            onRegenerate={(i) => narrateSegment(story.segments[i].id)}
          />
        </div>

        <aside className="right">
          {take && (
            <section className="card">
              <h3>{pending?.actOut ? 'Your take for the sentence' : 'Your motion take'}</h3>
              <p className="muted">
                You moved {Object.keys(take.user).map((c) => setting.characters[c as CharId].name).join(' and ')} for{' '}
                {(Math.max(take.user.A?.length ?? 0, take.user.B?.length ?? 0) / FPS).toFixed(1)} s.
                {Object.keys(take.user).length === 1 && ' The AI will move the other character.'}
              </p>
              {take.secondPass && <p className="hint">Drag {setting.characters[CHAR_IDS.find((c) => !take.user[c])!].name} now — the first motion replays while you record.</p>}
              {takeStep ? (
                <div className="steps"><span className="spinner" /> {takeStep}</div>
              ) : (
                <div className="actions">
                  <button className="primary" onClick={completeTake} disabled={take.secondPass}>
                    {pending?.actOut ? 'Complete text-guided motion' : Object.keys(take.user).length === 2 ? 'Record & narrate' : 'Complete with AI'}
                  </button>
                  {Object.keys(take.user).length === 1 && !take.secondPass && (
                    <button onClick={() => setTake({ ...take, secondPass: true })}>
                      Also move {setting.characters[other(Object.keys(take.user)[0] as CharId)].name}
                    </button>
                  )}
                  <button className="ghost" onClick={() => setTake(null)}>Discard take</button>
                </div>
              )}
            </section>
          )}

          {mode === 'revise' && !take && (
            <section className="card">
              <h3>Revise motion</h3>
              <p className="muted">Scrub the slider or click a segment to choose a frame, then drag a character to overwrite its recorded movement from that frame. The sentence stays as it is.</p>
              <button onClick={() => { setMode('record'); setCursor(null); }}>Back to recording</button>
            </section>
          )}

          <section className="card">
            <h3>Next sentence</h3>
            <p className="muted">Write the story first: give a direction and let the AI write the sentence, or type one yourself. The characters will act it out.</p>
            <div className="row">
              <input
                className="grow"
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                placeholder="Direction, e.g. “Moss gets scared and runs off”"
                onKeyDown={(e) => e.key === 'Enter' && !pending?.step && writeNextSentence()}
                disabled={!!pending?.step || mode === 'revise'}
              />
              <button onClick={writeNextSentence} disabled={!!pending?.step || mode === 'revise'} title="process 5: [tool compose] → [model_6 generate]~">
                ✍ Write
              </button>
            </div>
            <textarea
              rows={3}
              value={draftSentence}
              placeholder="…or type the next sentence here"
              disabled={!!pending?.step || mode === 'revise'}
              onChange={(e) => {
                const v = e.target.value;
                setPending((p) => (v || p?.analysis ? { ...(p ?? {}), sentence: v, motion: p?.analysis?.forSentence === v ? p.motion : undefined, actOut: false } : null));
              }}
            />
            {pending?.step && <div className="steps"><span className="spinner" /> {pending.step}</div>}
            {pending && !pending.step && pending.sentence.trim() && (!pending.analysis || analysisStale) && (
              <button className="primary" onClick={() => runAnalysis(pending.sentence.trim())} title="process 6">🎬 Animate this sentence</button>
            )}
            {pending?.analysis && !analysisStale && (
              <div className="analysis">
                <div className="muted small-title">Closest known actions</div>
                <div className="chips">
                  {pending.analysis.nearest.map((n) => (
                    <span key={n.name} className="chip">{n.name} <b>{n.similarity.toFixed(2)}</b></span>
                  ))}
                </div>
                <ActionBars action={pending.analysis.action} setting={setting} active={pending.analysis.active} />
              </div>
            )}
            {pending?.analysis && !analysisStale && !pending.step && !take && (
              <div className="actions">
                {pending.motion && <button className="primary" onClick={commitPending}>✓ Add to timeline</button>}
                {!pending.actOut ? (
                  <button onClick={() => setPending({ ...pending, actOut: true, motion: undefined })} title="process 7">🖐 Act it out myself</button>
                ) : (
                  <span className="hint">Drag one or both characters on the stage to act out the sentence.</span>
                )}
                <button onClick={regenerateMotion}>↻ {pending.actOut ? 'Let AI move both' : 'Regenerate motion'}</button>
                <button className="ghost" onClick={() => setPending(null)}>Discard</button>
              </div>
            )}
          </section>

          <section className="card help">
            <h3>How it works</h3>
            <ul>
              <li><b>Motion first:</b> in Record mode, drag a character. The AI recognizes the action, moves the other character, and narrates it.</li>
              <li><b>Text first:</b> write the next sentence; the AI animates it, or you act it out and the AI fills in the rest.</li>
              <li>Edit sentences in the timeline, delete one to regenerate, revise motion, and play the story.</li>
            </ul>
          </section>
        </aside>
      </main>
    </div>
  );
}

function Header({ page, setPage }: { page: string; setPage: (p: 'setting' | 'playground') => void }) {
  return (
    <header className="header">
      <h1>System X <span>two-character storytelling</span></h1>
      <nav>
        <button className={page === 'setting' ? 'on' : ''} onClick={() => setPage('setting')}>1 · Setting</button>
        <button className={page === 'playground' ? 'on' : ''} onClick={() => setPage('playground')}>2 · Playground</button>
      </nav>
    </header>
  );
}
