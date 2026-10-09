import { useCallback, useEffect, useState } from 'react';
import type { Category, Model3D, SceneObject } from '../shared/types';
import { tool3Compose } from '../shared/tools';
import { useSceneHistory } from './state';
import { VoiceInput } from './components/VoiceInput';
import { CategoryPicker } from './components/CategoryPicker';
import { GeneratePanel } from './components/GeneratePanel';
import { SearchPanel } from './components/SearchPanel';
import { SceneView } from './components/SceneView';

type Mode = 'generate' | 'search';

export default function App() {
  const [utterance, setUtterance] = useState(''); // r2
  const [category, setCategory] = useState<Category>('furniture'); // r3
  const [mode, setMode] = useState<Mode>('generate');
  const { scene, commit, undo, redo, canUndo, canRedo } = useSceneHistory(); // r4 / r9 / r14
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [gizmo, setGizmo] = useState<'translate' | 'rotate'>('translate');
  const latestScene = useLatest(scene);

  // [tool_3 compose] — shared by process 2 (r8) and process 3 (r13)
  const place = useCallback(
    (source: SceneObject['source']) => (model: Model3D) => {
      const { scene: next, placed } = tool3Compose(latestScene.current, model, { source, category });
      commit(next);
      setSelectedId(placed.id);
      setGizmo('translate');
    },
    [category, commit, latestScene],
  );

  // [human modify]
  const modify = useCallback(
    (id: string, patch: Partial<SceneObject>) => {
      commit({ objects: latestScene.current.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
    },
    [commit, latestScene],
  );
  const remove = useCallback(
    (id: string) => {
      commit({ objects: latestScene.current.objects.filter((o) => o.id !== id) });
      setSelectedId(null);
    },
    [commit, latestScene],
  );

  const selected = scene.objects.find((o) => o.id === selectedId) ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) remove(selectedId);
      else if (e.key === 'g') setGizmo('translate');
      else if (e.key === 'r') setGizmo('rotate');
      else if (e.key === 'Escape') setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, remove, selectedId]);

  return (
    <div className="app">
      <aside className="panel">
        <header>
          <h1>System X</h1>
          <p className="muted small">Speak an object, then generate it or find it, and arrange your room.</p>
        </header>
        <VoiceInput utterance={utterance} onUtterance={setUtterance} />
        <CategoryPicker value={category} onChange={setCategory} />
        <section className="card">
          <h2>
            <span className="step">3</span> Get the object
          </h2>
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={mode === 'generate'} className={mode === 'generate' ? 'active' : ''} onClick={() => setMode('generate')}>
              ✨ Generate new
            </button>
            <button role="tab" aria-selected={mode === 'search'} className={mode === 'search' ? 'active' : ''} onClick={() => setMode('search')}>
              📚 Find in library
            </button>
          </div>
          {/* keep both mounted so each flow's results survive switching tabs */}
          <div hidden={mode !== 'generate'}>
            <GeneratePanel utterance={utterance} category={category} scene={scene} onPlace={place('generated')} />
          </div>
          <div hidden={mode !== 'search'}>
            <SearchPanel utterance={utterance} category={category} scene={scene} onPlace={place('library')} />
          </div>
        </section>
      </aside>

      <main className="stage">
        <div className="toolbar">
          <button onClick={undo} disabled={!canUndo} title="Undo (⌘Z)">↶ Undo</button>
          <button onClick={redo} disabled={!canRedo} title="Redo (⇧⌘Z)">↷ Redo</button>
          <span className="sep" />
          {selected ? (
            <>
              <strong>{selected.model.name}</strong>
              <div className="seg">
                <button className={gizmo === 'translate' ? 'active' : ''} onClick={() => setGizmo('translate')} title="Move (G)">✥ Move</button>
                <button className={gizmo === 'rotate' ? 'active' : ''} onClick={() => setGizmo('rotate')} title="Rotate (R)">⟳ Rotate</button>
              </div>
              <button onClick={() => modify(selected.id, { scale: Math.max(0.2, round(selected.scale / 1.15)) })} title="Smaller">−</button>
              <span className="small">{Math.round(selected.scale * 100)}%</span>
              <button onClick={() => modify(selected.id, { scale: Math.min(5, round(selected.scale * 1.15)) })} title="Larger">+</button>
              <button className="danger" onClick={() => remove(selected.id)} title="Delete (Del)">🗑 Delete</button>
            </>
          ) : (
            <span className="muted small">Click an object to move, rotate, scale or delete it. Drag empty space to orbit.</span>
          )}
          <span className="grow" />
          <button
            className="link small"
            disabled={!scene.objects.length}
            onClick={() => {
              commit({ objects: [] });
              setSelectedId(null);
            }}
          >
            Clear scene
          </button>
        </div>
        <SceneView scene={scene} selectedId={selectedId} mode={gizmo} onSelect={setSelectedId} onModify={modify} />
        <ul className="objects">
          {scene.objects.map((o) => (
            <li key={o.id} className={o.id === selectedId ? 'active' : ''}>
              <button onClick={() => setSelectedId(o.id)}>
                {o.source === 'generated' ? '✨' : '📚'} {o.model.name}
              </button>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}

const round = (v: number) => Math.round(v * 100) / 100;

function useLatest<T>(v: T) {
  const [ref] = useState(() => ({ current: v }));
  ref.current = v;
  return ref;
}
