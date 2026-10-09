import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Attempt, Feedback, Match, ProjectFile, Region, Tutorial, Video } from './types';
import { extractAudio, extractRegions, extractPitchEstimates } from './pipeline/extract';
import { pitchToNotes } from './pipeline/notes';
import { composeTutorial, modifyTutorial } from './pipeline/compose';
import { matchRegions } from './pipeline/match';
import { assignStages } from './pipeline/stages';
import { callModel, getPitchProvider, setPitchProvider, type PitchProvider } from './model/provider';
import { Player } from './audio/player';
import { Timeline } from './components/Timeline';
import { ProgressView } from './components/ProgressView';
import { MatchView } from './components/MatchView';
import { RegionEditor } from './components/RegionEditor';
import { PracticePanel } from './components/PracticePanel';

type Tab = 'practice' | 'similar' | 'edit';
interface StepState { label: string; status: 'pending' | 'running' | 'done' | 'cached'; detail?: string; frac?: number }

const P1_STEPS = [
  'Extract audio from video',
  'Separate voice and instruments',
  'Find sung phrases',
  'Estimate vocal pitch',
  'Convert pitch to notes',
  'Compose tutorial',
];

async function loadProject(key: string): Promise<ProjectFile | null> {
  try {
    const r = await fetch(`/api/project/${encodeURIComponent(key)}`);
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
function saveProject(p: ProjectFile) {
  fetch(`/api/project/${encodeURIComponent(p.key)}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p),
  }).catch(() => undefined);
}

function useWidth<T extends HTMLElement>() {
  const [w, setW] = useState(800);
  const roRef = useRef<ResizeObserver | null>(null);
  // callback ref: works for elements that mount after the first render
  const ref = useCallback((el: T | null) => {
    roRef.current?.disconnect();
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    roRef.current = ro;
  }, []);
  return [ref, w] as const;
}

export default function App() {
  const [tutorial, setTutorial] = useState<Tutorial | null>(null);
  const [steps, setSteps] = useState<StepState[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('practice');
  const [matches, setMatches] = useState<{ queryId: string; list: Match[] } | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [history, setHistory] = useState<Region[][]>([]);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [mix, setMix] = useState({ voice: 1, instrument: 1 });
  const [provider, setProv] = useState<PitchProvider>(getPitchProvider());
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<Player | null>(null);
  const [mainRef, mainW] = useWidth<HTMLDivElement>();
  const [sideRef, sideW] = useWidth<HTMLDivElement>();

  // ---- P1: video_1 → tutorial_1 -------------------------------------------------------------
  const runPipeline = useCallback(async (file: File, useCache: boolean) => {
    setError(null);
    setTutorial(null);
    setFeedback(null);
    setMatches(null);
    const st: StepState[] = P1_STEPS.map((label) => ({ label, status: 'pending' }));
    const upd = (i: number, patch: Partial<StepState>) => { st[i] = { ...st[i], ...patch }; setSteps([...st]); };
    setSteps([...st]);
    try {
      const url = URL.createObjectURL(file);
      const duration = await new Promise<number>((res) => {
        const v = document.createElement('video');
        v.preload = 'metadata';
        v.onloadedmetadata = () => res(v.duration);
        v.onerror = () => res(0);
        v.src = url;
      });
      const key = `${file.name}-${file.size}`;
      const video: Video = { file, url, name: file.name, duration, key };
      const cached = useCache ? await loadProject(key) : null;

      upd(0, { status: 'running' });
      const audio = await extractAudio(file); // tool_1 extract
      upd(0, { status: 'done' });

      upd(1, { status: 'running' });
      const { voice, instrument } = await callModel('decompose', {
        audio, onProgress: (_m, f) => upd(1, { frac: f }),
      }); // model_1 decompose
      upd(1, { status: 'done', frac: undefined });

      let regions: Region[], pitch, notes;
      if (cached && cached.notes?.length) {
        regions = cached.regions; pitch = cached.pitch; notes = cached.notes;
        setAttempts(cached.attempts ?? []);
        [2, 3, 4].forEach((i) => upd(i, { status: 'cached' }));
      } else {
        setAttempts([]);
        upd(2, { status: 'running' });
        regions = extractRegions(voice); // tool_1 extract
        upd(2, { status: 'done', detail: `${regions.length} phrases` });
        upd(3, { status: 'running', detail: getPitchProvider() === 'claude' ? 'Claude picks the contour from pitch candidates' : 'local tracker' });
        pitch = await extractPitchEstimates(voice, regions, (m, f) => upd(3, { detail: m, frac: f })); // model_2 extract
        upd(3, { status: 'done', frac: undefined });
        upd(4, { status: 'running' });
        notes = pitchToNotes(pitch, { quantize: true }); // tool_1 translate
        upd(4, { status: 'done', detail: `${notes.length} notes` });
      }
      upd(5, { status: 'running' });
      const t = composeTutorial(video, voice, instrument, regions, notes, pitch, cached?.version ?? 1); // tool_2 compose
      upd(5, { status: 'done' });
      setHistory([]);
      setSelectedId(t.regions[0]?.id ?? null);
      setTutorial(t);
      setSteps(null);
    } catch (e) {
      setError(String((e as Error).message || e));
    }
  }, []);

  // player lifecycle
  useEffect(() => {
    if (!tutorial) return;
    const p = new Player(tutorial.voice, tutorial.instrument, videoRef.current);
    playerRef.current = p;
    return () => p.stop();
  }, [tutorial?.voice, tutorial?.instrument]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { playerRef.current?.setVideo(videoRef.current); });
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const p = playerRef.current;
      if (p) { setPlayhead(p.time()); setPlaying(p.playing); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // persistence
  useEffect(() => {
    if (!tutorial) return;
    saveProject({
      key: tutorial.video.key, name: tutorial.video.name, version: tutorial.version,
      regions: tutorial.regions, notes: tutorial.notes, pitch: tutorial.pitch, attempts,
    });
  }, [tutorial?.regions, tutorial?.version, attempts]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- tool_1 assign: region_stages (re-derived whenever scores or regions change: P4 and P5) --
  const stages = useMemo(() => (tutorial ? assignStages(tutorial.regions, attempts) : {}), [tutorial?.regions, attempts]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!tutorial) {
    return (
      <div className="landing">
        <h1>System X <span>sing-along tutor</span></h1>
        <p>Load a music video. The app separates the singing from the instruments, cuts the song into phrases,
          transcribes the melody, and lets you practise each phrase with pitch feedback.</p>
        <label className="drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) { setPendingFile(f); runPipeline(f, true); } }}>
          <input type="file" accept="video/*,audio/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setPendingFile(f); runPipeline(f, true); } }} />
          <span>Drop a video here or click to choose (MP4 / WebM; stereo works best)</span>
        </label>
        <ProviderSelect value={provider} onChange={(p) => { setPitchProvider(p); setProv(p); }} />
        {steps && (
          <ol className="steps">
            {steps.map((s, i) => (
              <li key={i} className={s.status}>
                <span className="dot" />{s.label}
                {s.detail && <span className="muted"> — {s.detail}</span>}
                {s.frac !== undefined && s.status === 'running' && <progress value={s.frac} max={1} />}
              </li>
            ))}
          </ol>
        )}
        {error && <p className="error">{error} {pendingFile && <button onClick={() => runPipeline(pendingFile, false)}>Retry</button>}</p>}
      </div>
    );
  }

  const regions = tutorial.regions;
  const selected = regions.find((r) => r.id === selectedId) ?? null;
  const duration = tutorial.video.duration || tutorial.voice.samples.length / tutorial.voice.sampleRate;
  const player = playerRef.current;

  // ---- P2: human modify → tutorial_2 / regions_2 -------------------------------------------------
  const changeRegions = (next: Region[], select?: string) => {
    setHistory((h) => [...h.slice(-30), regions]);
    setTutorial(modifyTutorial(tutorial, next));
    setMatches(null);
    if (select) setSelectedId(select);
    else if (!next.some((r) => r.id === selectedId)) setSelectedId(null);
  };
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setTutorial(modifyTutorial(tutorial, prev));
  };

  // ---- P3: human select → tool_1 match ----------------------------------------------------------
  const findSimilar = (r: Region) => {
    setMatches({ queryId: r.id, list: matchRegions(r, regions, tutorial.notes) });
    setTab('similar');
  };

  const playRegion = (r: Region) => {
    if (!player) return;
    player.setMix(mix);
    player.play(r.start, r.end);
  };
  const togglePlay = () => {
    if (!player) return;
    if (player.playing) player.stop();
    else { player.setMix(mix); player.play(player.time() >= duration - 0.1 ? 0 : player.time()); }
  };

  const queryRegion = matches ? regions.find((r) => r.id === matches.queryId) : null;
  const highlight = matches && tab === 'similar' ? Object.fromEntries(matches.list.map((m) => [m.regionId, m.similarity])) : undefined;

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="file">{tutorial.video.name}</span>
        <span className="badge" title="tutorial version (increments on region edits)">tutorial v{tutorial.version}</span>
        <div className="spacer" />
        <ProviderSelect value={provider} onChange={(p) => { setPitchProvider(p); setProv(p); }} />
        <button onClick={() => { if (confirm('Re-run the analysis? Edited regions and attempts for this video will be replaced.')) runPipeline(tutorial.video.file, false); }}>Re-analyse</button>
        <button onClick={() => { player?.stop(); setTutorial(null); }}>New video</button>
      </header>
      <div className="layout">
        <main ref={mainRef}>
          <div className="top">
            <video ref={videoRef} src={tutorial.video.url} muted playsInline />
            <div className="transport">
              <button className="primary" onClick={togglePlay}>{playing ? '❚❚ Pause' : '▶ Play'}</button>
              <span className="time">{playhead.toFixed(1)} / {duration.toFixed(1)} s</span>
              <label>Voice <input type="range" min={0} max={1} step={0.05} value={mix.voice}
                onChange={(e) => { const m = { ...mix, voice: Number(e.target.value) }; setMix(m); player?.setMix(m); }} /></label>
              <label>Instruments <input type="range" min={0} max={1} step={0.05} value={mix.instrument}
                onChange={(e) => { const m = { ...mix, instrument: Number(e.target.value) }; setMix(m); player?.setMix(m); }} /></label>
              <h4>Progress</h4>
              <ProgressView regions={regions} stages={stages} duration={duration} width={Math.max(200, mainW - 420)}
                version={attempts.length} onSelect={setSelectedId} />
            </div>
          </div>
          <Timeline
            duration={duration} regions={regions} notes={tutorial.notes} stages={stages}
            selectedId={selectedId} highlight={highlight} queryId={tab === 'similar' ? matches?.queryId : null}
            playhead={playhead} editable={tab === 'edit'} width={mainW}
            onSelect={(id) => { setSelectedId(id); }}
            onSeek={(t) => player?.seek(t)}
            onChange={(next) => changeRegions(next)}
          />
          {selected && (
            <div className="region-bar">
              <b>{selected.name}</b>
              <span className="muted">{selected.start.toFixed(1)}–{selected.end.toFixed(1)} s · {stages[selected.id]}</span>
              <button onClick={() => playRegion(selected)}>▶ Play phrase</button>
              <button onClick={() => { setTab('practice'); }}>🎤 Practise</button>
              <button onClick={() => findSimilar(selected)}>≈ Find similar</button>
              <button onClick={() => setTab('edit')}>✎ Edit</button>
            </div>
          )}
        </main>
        <aside ref={sideRef}>
          <nav className="tabs">
            {(['practice', 'similar', 'edit'] as Tab[]).map((t) => (
              <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
                {t === 'practice' ? 'Practise' : t === 'similar' ? 'Similar phrases' : 'Edit regions'}
              </button>
            ))}
          </nav>
          <div className="panel">
            {tab === 'practice' && (selected && player ? (
              <PracticePanel
                tutorial={tutorial} region={selected} player={player} attempts={attempts}
                feedback={feedback} width={Math.max(260, sideW - 26)} playhead={playhead}
                onFeedback={(f) => { setFeedback(f); setAttempts((a) => [...a, f.attempt]); }}
                onSelfScore={(id, s) => {
                  // P5 human modify: score_1 → score_2; stages and progress view re-derive from it
                  setAttempts((a) => a.map((x) => (x.id === id ? { ...x, selfScore: s } : x)));
                  setFeedback((f) => (f && f.attempt.id === id ? { ...f, attempt: { ...f.attempt, selfScore: s } } : f));
                }}
              />
            ) : <p className="muted">Select a phrase on the timeline to practise it.</p>)}
            {tab === 'similar' && (
              queryRegion && matches ? (
                <MatchView query={queryRegion} matches={matches.list} regions={regions} notes={tutorial.notes}
                  onSelect={setSelectedId} onPlay={playRegion} />
              ) : (
                <div>
                  <p className="muted">Select a phrase and press “Find similar” to see other phrases with the same melody.</p>
                  {selected && <button onClick={() => findSimilar(selected)}>Find phrases similar to {selected.name}</button>}
                </div>
              )
            )}
            {tab === 'edit' && (
              <RegionEditor regions={regions} selectedId={selectedId} playhead={playhead} duration={duration}
                canUndo={history.length > 0} onChange={changeRegions} onUndo={undo} onSelect={setSelectedId} />
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function ProviderSelect({ value, onChange }: { value: PitchProvider; onChange: (p: PitchProvider) => void }) {
  return (
    <label className="provider">
      Pitch model
      <select value={value} onChange={(e) => onChange(e.target.value as PitchProvider)}>
        <option value="claude">Claude (via Claude Code CLI)</option>
        <option value="local">Local tracker (fast, offline)</option>
      </select>
    </label>
  );
}
