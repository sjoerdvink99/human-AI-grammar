import { useState } from 'react';
import { CanvasView } from './components/CanvasView';
import { HierarchyView } from './components/HierarchyView';
import { useStore } from './store';
import { levelFromNumber } from './tools';

const LEVEL_LABEL = { keywords: 'Keywords', points: 'Key points', summary: 'Summary', full: 'Full text' };

export default function App() {
  const activeId = useStore((s) => s.activeId);
  const canvas = useStore((s) => s.canvases[s.activeId]);
  const hierarchy = useStore((s) => s.hierarchy);
  const canvases = useStore((s) => s.canvases);
  const splitChildId = useStore((s) => s.splitChildId);
  const clipboard = useStore((s) => s.clipboard);
  const titleStatus = useStore((s) => s.titleStatus);
  const st = useStore.getState;
  const [draft, setDraft] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  if (!canvas) {
    // state inconsistency (e.g. corrupted storage): fall back to first canvas
    const first = hierarchy[0]?.id;
    if (first && first !== activeId) st().setActive(first);
    return null;
  }

  const childCanvases = hierarchy.filter((h) => h.parentId === activeId && canvases[h.id]);
  const parentId = hierarchy.find((h) => h.id === activeId)?.parentId;
  const hasAnswer = canvas.nodes.some((n) => n.kind === 'response' && !n.status);
  const split = splitChildId && canvases[splitChildId] ? splitChildId : null;

  const submit = (kind: 'prompt' | 'note') => {
    st().addText(draft, kind); // P1
    setDraft('');
  };

  return (
    <div className="app">
      <HierarchyView />
      <main>
        <header>
          <div className="title-block">
            {parentId && canvases[parentId] && (
              <button className="link small" onClick={() => st().setActive(parentId)}>
                ↖ {canvases[parentId].title}
              </button>
            )}
            <h1>{canvas.title}</h1>
            <button
              onClick={() => st().suggestTitle()}
              disabled={!hasAnswer || titleStatus === 'pending'}
              title={hasAnswer ? 'Let the model name this canvas from its nodes (P14)' : 'Ask a question first'}
            >
              {titleStatus === 'pending' ? 'Naming…' : '✨ Suggest title'}
            </button>
            {titleStatus === 'error' && <span className="error small">failed — try again</span>}
          </div>
          <label className="detail" title="Detail level of answers on this canvas (P8)">
            <span>Detail</span>
            <input
              type="range"
              min={0}
              max={3}
              step={1}
              value={canvas.detail}
              onChange={(e) => st().setDetail(Number(e.target.value))}
            />
            <span className="detail-name">{LEVEL_LABEL[levelFromNumber(canvas.detail)]}</span>
          </label>
          <label className="split">
            <span>Side by side</span>
            <select value={split ?? ''} onChange={(e) => st().setSplit(e.target.value || null)} disabled={!childCanvases.length}>
              <option value="">{childCanvases.length ? 'off' : 'no sub-canvases'}</option>
              {childCanvases.map((h) => (
                <option key={h.id} value={h.id}>
                  {canvases[h.id].title}
                </option>
              ))}
            </select>
          </label>
        </header>

        <div className={`stage ${split ? 'is-split' : ''}`}>
          <section className="pane">
            <CanvasView key={activeId} canvasId={activeId} onSelectionIds={setSelectedIds} allowPaneAdd />
            {canvas.nodes.length === 0 && (
              <div className="empty">
                <p>Type a question below to start, then select it and press <b>Ask</b>.</p>
                <p className="muted">Double-click the background to drop a note · Shift-drag to box-select</p>
              </div>
            )}
          </section>
          {split && (
            <section className="pane child">
              <div className="pane-bar">
                <span>
                  Sub-canvas: <b>{canvases[split].title}</b>
                </span>
                {clipboard ? (
                  <>
                    <span className="hint">Click an empty spot here to place {clipboard.nodes.length} node(s)</span>
                    <button onClick={() => st().cancelClipboard()}>Cancel</button>
                  </>
                ) : (
                  <button
                    disabled={!selectedIds.length}
                    onClick={() => st().copySelection(selectedIds)}
                    title="Shift-drag on the left canvas to select nodes, then copy them here (P21)"
                  >
                    Copy {selectedIds.length || ''} selected from left →
                  </button>
                )}
                <button onClick={() => st().setActive(split)}>Open</button>
                <button onClick={() => st().setSplit(null)}>✕</button>
              </div>
              <CanvasView key={split} canvasId={split} onPanePick={clipboard ? (at) => st().dropClipboard(at) : undefined} />
            </section>
          )}
        </div>

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            submit('prompt');
          }}
        >
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Write a question or a note to add to the canvas…"
            rows={2}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit('prompt');
              }
            }}
          />
          <div className="composer-actions">
            <button type="submit" disabled={!draft.trim()}>
              Add question
            </button>
            <button type="button" disabled={!draft.trim()} onClick={() => submit('note')}>
              Add note
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
