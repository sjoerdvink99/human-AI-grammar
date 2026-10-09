import { useEffect, useState } from 'react';
import type { CombinationSettings, StoryBlock, StorylineSettings, TransformationSettings, Trope } from '../shared/types.ts';
import { api } from './api.ts';
import { emptyCanvas, starterCanvas, useCanvas } from './state/canvasStore.ts';
import { usePersistentState } from './state/usePersistentState.ts';
import { Canvas } from './components/Canvas.tsx';
import { BlockEditor } from './components/BlockEditor.tsx';
import { CombinationPanel } from './components/CombinationPanel.tsx';
import { TransformationPanel } from './components/TransformationPanel.tsx';
import { StorylinePanel } from './components/StorylinePanel.tsx';
import { TropeTable } from './components/TropeTable.tsx';

type Mode = 'combine' | 'transform' | 'storyline' | 'tropes';
const MODES: { key: Mode; label: string }[] = [
  { key: 'combine', label: 'Combine' },
  { key: 'transform', label: 'Transform' },
  { key: 'storyline', label: 'Storyline' },
  { key: 'tropes', label: 'Trope database' },
];
const TARGET_LABEL: Record<Mode, string> = { combine: 'combine target', transform: 'transform target', storyline: 'storyline target', tropes: '' };

const blockContext = (b: StoryBlock) => `${b.title}: ${b.text}`.trim();

export default function App() {
  const canvasApi = useCanvas();
  const { canvas } = canvasApi;
  const [mode, setMode] = usePersistentState<Mode>('storycanvas.mode', () => 'combine');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // target_block_1 (combine), target_block_2 (transform), target_story_block_1 (storyline)
  const [targets, setTargets] = usePersistentState<Record<'combine' | 'transform' | 'storyline', string | null>>('storycanvas.targets', () => ({
    combine: null,
    transform: null,
    storyline: null,
  }));
  const [tropes, setTropes] = useState<Trope[]>([]);
  const [tropeError, setTropeError] = useState<string | null>(null);

  const [combinationSettings, setCombinationSettings] = usePersistentState<CombinationSettings>('storycanvas.combinationSettings', () => ({
    context: '',
    seedTropeId: null,
    additiveTropeId: null,
    additiveStrategy: 'similar',
    count: 3,
    guidance: '',
  }));
  const [transformationSettings, setTransformationSettings] = usePersistentState<TransformationSettings>('storycanvas.transformationSettings', () => ({
    context: '',
    seedTropeId: null,
    intensity: 'moderate',
    count: 3,
    guidance: '',
  }));
  const [storylineSettings, setStorylineSettings] = usePersistentState<StorylineSettings>('storycanvas.storylineSettings', () => ({
    direction: 'continue',
    count: 3,
    beats: 4,
    guidance: '',
    minScore: 4,
    maxRounds: 3,
  }));

  useEffect(() => {
    api.tropes().then(setTropes, (e) => setTropeError((e as Error).message));
  }, []);

  const block = (id: string | null) => canvas.blocks.find((b) => b.id === id);
  const selected = block(selectedId);

  // [human select] — clicking a block sets the target of the active mode
  function select(id: string | null) {
    setSelectedId(id);
    if (!id || mode === 'tropes') return;
    if (targets[mode] !== id) {
      setTargets({ ...targets, [mode]: id });
      const b = block(id);
      // prefill the instruction record's context from the newly selected target
      if (b && mode === 'combine') setCombinationSettings({ ...combinationSettings, context: blockContext(b) });
      if (b && mode === 'transform') setTransformationSettings({ ...transformationSettings, context: blockContext(b) });
    }
  }

  const activeTargetId = mode === 'tropes' ? null : targets[mode];

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          Story Canvas <span className="muted small">trope-based ideation</span>
        </div>
        {/* P1 [human expand] */}
        <div className="toolbar">
          <button onClick={() => select(canvasApi.addBlock('plot'))}>+ Plot</button>
          <button onClick={() => select(canvasApi.addBlock('character'))}>+ Character</button>
          <button onClick={() => select(canvasApi.addBlock('setting'))}>+ Setting</button>
          <span className="sep" />
          <button
            className="ghost"
            onClick={() => {
              if (confirm('Replace the canvas with the example story?')) canvasApi.setCanvas(starterCanvas());
            }}
          >
            Example
          </button>
          <button
            className="ghost"
            onClick={() => {
              if (confirm('Clear the whole canvas?')) canvasApi.setCanvas(emptyCanvas());
            }}
          >
            Clear
          </button>
        </div>
      </header>

      <main className="main">
        <section className="left">
          <Canvas api={canvasApi} selectedId={selectedId} targetId={activeTargetId} targetLabel={TARGET_LABEL[mode]} onSelect={select} />
          {selected ? (
            <BlockEditor block={selected} api={canvasApi} onClose={() => setSelectedId(null)} />
          ) : (
            <div className="editor hint muted small">
              Click a block to edit it and make it the target. Drag from a block's right handle to another block to link them —
              plot→plot links set the story order; links to characters and settings mark who and where.
            </div>
          )}
        </section>

        <aside className="right">
          <nav className="tabs">
            {MODES.map((m) => (
              <button key={m.key} className={mode === m.key ? 'on' : ''} onClick={() => setMode(m.key)}>
                {m.label}
              </button>
            ))}
          </nav>
          <div className="tab-body">
            {tropeError && <p className="error">Trope database: {tropeError}</p>}
            {mode === 'combine' && (
              <CombinationPanel
                target={block(targets.combine)}
                canvasApi={canvasApi}
                tropes={tropes}
                settings={combinationSettings}
                setSettings={setCombinationSettings}
              />
            )}
            {mode === 'transform' && (
              <TransformationPanel
                target={block(targets.transform)}
                canvasApi={canvasApi}
                tropes={tropes}
                settings={transformationSettings}
                setSettings={setTransformationSettings}
              />
            )}
            {mode === 'storyline' && (
              <StorylinePanel target={block(targets.storyline)} canvasApi={canvasApi} settings={storylineSettings} setSettings={setStorylineSettings} />
            )}
            {mode === 'tropes' && (
              <TropeTable
                tropes={tropes}
                onUseAsSeed={(t, m) => {
                  if (m === 'combine') setCombinationSettings({ ...combinationSettings, seedTropeId: t.id, additiveTropeId: combinationSettings.additiveTropeId === t.id ? null : combinationSettings.additiveTropeId });
                  else setTransformationSettings({ ...transformationSettings, seedTropeId: t.id });
                  setMode(m);
                }}
                onUseAsAdditive={(t) => {
                  setCombinationSettings({ ...combinationSettings, additiveTropeId: t.id, seedTropeId: combinationSettings.seedTropeId === t.id ? null : combinationSettings.seedTropeId });
                  setMode('combine');
                }}
              />
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
