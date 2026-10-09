import { useEffect, useReducer, useState } from 'react';
import { AutomaticPanel } from './components/AutomaticPanel';
import { Canvas } from './components/Canvas';
import { ManualPanel } from './components/ManualPanel';
import { RoomEditor } from './components/RoomEditor';
import { WireframePanel } from './components/WireframePanel';
import { activeWorkspace, currentLayoutKey, initialState, persist, reducer } from './store';
import type { Mode } from './types';

const MODES: { id: Mode; label: string; sub: string }[] = [
  { id: 'manual', label: 'Manual', sub: 'place pieces by voice or catalog' },
  { id: 'automatic', label: 'Automatic', sub: 'furnish the whole room' },
  { id: 'wireframe', label: 'Wireframe', sub: 'zones first, then furniture' },
];

export default function App() {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  const [renaming, setRenaming] = useState<string | null>(null);
  const ws = activeWorkspace(state);
  const key = currentLayoutKey(state);

  useEffect(() => persist(state), [state]);

  // keyboard: Delete, R, Ctrl/Cmd+C, Ctrl/Cmd+V, Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'c') dispatch({ type: 'copy' });
      else if (mod && e.key.toLowerCase() === 'v') dispatch({ type: 'paste' });
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (key && state.selection.length) dispatch({ type: 'removeItems', key, ids: state.selection });
        else if (state.selectedZoneId) dispatch({ type: 'removeZone', id: state.selectedZoneId });
        else return;
        e.preventDefault();
      } else if (e.key.toLowerCase() === 'r' && !mod && key && state.selection.length) {
        dispatch({ type: 'rotateItems', key, ids: state.selection });
      } else if (e.key === 'Escape') {
        dispatch({ type: 'selectItems', ids: [] });
        dispatch({ type: 'setLocation', location: null });
        dispatch({ type: 'setDrawnArea', area: null });
        dispatch({ type: 'setCatalogChoice', spec: null });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [key, state.selection, state.selectedZoneId]);

  const panelKey = `${ws.id}-${state.mode}`;

  return (
    <div className="app">
      <header>
        <div className="brand">Room Layout</div>
        {/* P8: workspaces* + active_workspace */}
        <nav className="workspaces">
          {state.workspaces.map((w) => (
            <div key={w.id} className={`ws-tab ${w.id === ws.id ? 'on' : ''}`} onClick={() => dispatch({ type: 'selectWorkspace', id: w.id })}
              onDoubleClick={() => setRenaming(w.id)}>
              {renaming === w.id ? (
                <input autoFocus defaultValue={w.name}
                  onBlur={(e) => { dispatch({ type: 'renameWorkspace', id: w.id, name: e.target.value || w.name }); setRenaming(null); }}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
              ) : (
                <span>{w.name}</span>
              )}
              {state.workspaces.length > 1 && (
                <button className="x" title="Delete workspace"
                  onClick={(e) => { e.stopPropagation(); if (confirm(`Delete ${w.name}?`)) dispatch({ type: 'deleteWorkspace', id: w.id }); }}>×</button>
              )}
            </div>
          ))}
          <button className="ws-add" onClick={() => dispatch({ type: 'addWorkspace' })} title="New workspace">＋</button>
          <button className="ws-add" onClick={() => dispatch({ type: 'duplicateWorkspace' })} title="Duplicate workspace">⧉</button>
        </nav>
        <label className="toggle" title="Speak a confirmation after each voice request">
          <input type="checkbox" checked={state.voiceFeedback} onChange={() => dispatch({ type: 'toggleVoiceFeedback' })} /> Voice feedback
        </label>
      </header>

      <div className="body">
        <aside>
          <div className="modes">
            {MODES.map((m) => (
              <button key={m.id} className={state.mode === m.id ? 'on' : ''} onClick={() => dispatch({ type: 'setMode', mode: m.id })}>
                <b>{m.label}</b>
                <small>{m.sub}</small>
              </button>
            ))}
          </div>
          {state.mode === 'manual' && <ManualPanel key={panelKey} state={state} dispatch={dispatch} />}
          {state.mode === 'automatic' && <AutomaticPanel key={panelKey} state={state} dispatch={dispatch} />}
          {state.mode === 'wireframe' && <WireframePanel key={panelKey} state={state} dispatch={dispatch} />}
        </aside>

        <main>
          <div className="toolbar">
            <RoomEditor state={state} dispatch={dispatch} />
            <span className="sep" />
            {key && (
              <>
                <button disabled={!state.selection.length} onClick={() => dispatch({ type: 'rotateItems', key, ids: state.selection })}>⟳ Rotate</button>
                <button disabled={!state.selection.length} onClick={() => dispatch({ type: 'removeItems', key, ids: state.selection })}>🗑 Delete</button>
                <span className="sep" />
                {/* P8: copied_furniture* → compose into another workspace */}
                <button disabled={!state.selection.length} onClick={() => dispatch({ type: 'copy' })} title="Ctrl/Cmd+C">Copy</button>
                <button disabled={!state.clipboard.length} onClick={() => dispatch({ type: 'paste' })} title="Ctrl/Cmd+V">
                  Paste{state.clipboard.length ? ` (${state.clipboard.length})` : ''}
                </button>
                <span className="hint">
                  {state.selection.length ? `${state.selection.length} selected` : 'Shift-click to select several; copy, switch workspace, paste.'}
                </span>
              </>
            )}
          </div>
          <div className="stage">
            <Canvas state={state} dispatch={dispatch} />
          </div>
        </main>
      </div>
    </div>
  );
}
