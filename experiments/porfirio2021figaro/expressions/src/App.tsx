import { useEffect, useMemo, useState } from 'react';
import type { CompiledProgram, ExecutionTrace, InteractionProgram, Layout, SceneRecording } from './types';
import { projectLayout } from './pipeline/projectLayout';
import { selectUndefinedUtterances } from './pipeline/compose';
import { toExecutionTrace, composeProgram } from './pipeline/synthesis';
import { compileProgram } from './pipeline/compiler';
import { regionAt } from './pipeline/geometry';
import { LayoutEditor } from './components/LayoutEditor';
import { DemonstratePanel } from './components/DemonstratePanel';
import { UndefinedSpeechPanel } from './components/UndefinedSpeechPanel';
import { ProgramPanel } from './components/ProgramPanel';
import { RunPanel } from './components/RunPanel';

const DEFAULT_LAYOUT: Layout = {
  width: 900,
  height: 540,
  regions: [
    { id: 'r1', name: 'entrance', x: 30, y: 200, w: 150, h: 140, color: '#4fd1c5' },
    { id: 'r2', name: 'reception', x: 360, y: 190, w: 200, h: 160, color: '#f6ad55' },
    { id: 'r3', name: 'gallery', x: 690, y: 40, w: 180, h: 160, color: '#90cdf4' },
    { id: 'r4', name: 'exit', x: 690, y: 360, w: 180, h: 150, color: '#f687b3' },
  ],
  start: { human: { x: 80, y: 470 }, robot: { x: 460, y: 300 } },
};

type Tab = 'layout' | 'demonstrate' | 'review' | 'program' | 'run';

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [tab, setTab] = useState<Tab>('layout');
  const [layout, setLayout] = useState<Layout>(() => load('sx.layout', DEFAULT_LAYOUT)); // layout_1
  const [recordings, setRecordings] = useState<SceneRecording[]>(() => load('sx.recordings', [])); // scene_recordings
  const [recVersion, setRecVersion] = useState(0);
  const [traces, setTraces] = useState<ExecutionTrace[]>([]); // execution_traces_1
  const [program, setProgram] = useState<InteractionProgram | null>(null); // interaction_program_1
  const [programVersion, setProgramVersion] = useState(-1);
  const [compiled, setCompiled] = useState<CompiledProgram | null>(null); // compiled_program_1
  const [compiledFrom, setCompiledFrom] = useState<InteractionProgram | null>(null);

  // [tool_1 translate] layout_1 -> projected_layout_1, whenever the layout changes
  const projected = useMemo(() => projectLayout(layout), [layout]);

  useEffect(() => localStorage.setItem('sx.layout', JSON.stringify(layout)), [layout]);
  useEffect(() => {
    // audio object URLs only live for the session
    const persist = recordings.map((r) => ({ ...r, utterances: r.utterances.map(({ audioUrl, ...u }) => u) }));
    localStorage.setItem('sx.recordings', JSON.stringify(persist));
  }, [recordings]);

  const updateRecordings = (next: SceneRecording[]) => {
    setRecordings(next);
    setRecVersion((v) => v + 1);
  };

  const undefinedCount = useMemo(() => selectUndefinedUtterances(recordings).length, [recordings]);
  const blockedReason =
    recordings.length === 0
      ? 'Record at least one scene first.'
      : undefinedCount > 0
        ? `${undefinedCount} utterance(s) still need a label (Review speech).`
        : undefined;

  const synthesize = () => {
    const startRegions = { human: regionAt(layout, layout.start.human), robot: regionAt(layout, layout.start.robot) };
    const t = recordings.map((r) => toExecutionTrace(r, startRegions)); // [tool_4 translate]
    setTraces(t);
    setProgram(composeProgram(t)); // [tool_4 compose]
    setProgramVersion(recVersion);
  };

  const compile = () => {
    if (!program) return;
    setCompiled(compileProgram(program)); // [tool_1 translate]
    setCompiledFrom(program);
  };

  const tabs: [Tab, string, string?][] = [
    ['layout', '1 · Layout'],
    ['demonstrate', '2 · Demonstrate', recordings.length ? String(recordings.length) : undefined],
    ['review', '3 · Review speech', undefinedCount ? String(undefinedCount) : undefined],
    ['program', '4 · Program'],
    ['run', '5 · Run'],
  ];

  return (
    <div className="app">
      <header>
        <div className="brand">
          System X <span>author robot interactions by acting them out on a tabletop</span>
        </div>
        <nav>
          {tabs.map(([id, label, count]) => (
            <button key={id} className={tab === id ? 'tab on' : 'tab'} onClick={() => setTab(id)}>
              {label}
              {count && <span className={`count ${id === 'review' ? 'alert' : ''}`}>{count}</span>}
            </button>
          ))}
        </nav>
      </header>
      <main>
        {tab === 'layout' && <LayoutEditor layout={layout} projected={projected} onChange={setLayout} />}
        {tab === 'demonstrate' && (
          <DemonstratePanel
            layout={layout}
            projected={projected}
            sceneCount={recordings.length}
            onRecorded={(r) => updateRecordings([...recordings, r])}
          />
        )}
        {tab === 'review' && (
          <UndefinedSpeechPanel
            recordings={recordings}
            onApply={updateRecordings}
            onDelete={(id) => updateRecordings(recordings.filter((r) => r.id !== id))}
          />
        )}
        {tab === 'program' && (
          <ProgramPanel
            traces={traces}
            program={program}
            canSynthesize={!blockedReason}
            blockedReason={blockedReason}
            onSynthesize={synthesize}
            stale={programVersion !== recVersion}
          />
        )}
        {tab === 'run' && (
          <RunPanel
            layout={layout}
            projected={projected}
            program={program}
            compiled={compiled}
            onCompile={compile}
            stale={!!compiled && compiledFrom !== program}
          />
        )}
      </main>
    </div>
  );
}
