import { useState } from 'react';
import type { Notebook, Slide, SlideElement } from '../../../shared/types';
import { newId } from '../../../shared/templates';
import SlideCanvas from './SlideCanvas';
import TitleChooser from './TitleChooser';
import OutputView from './OutputView';

// Process 3 / process 4 [human modify] and process 5 trigger.
interface Props {
  slide: Slide;
  notebook: Notebook;
  selectedCells: string[];
  changedCells: string[];
  refreshing: boolean;
  refreshLog: string[] | null;
  canUndo: boolean;
  generating: boolean;
  onChange: (slide: Slide) => void;
  onRefresh: () => void;
  onUndo: () => void;
  onRegenerate: () => void;
  onDiscard: () => void;
  onShowCells: (ids: string[]) => void;
}

export default function SlideEditor(p: Props) {
  const { slide, onChange } = p;
  const [selectedEl, setSelectedEl] = useState<string | null>(null);
  const [showOutputs, setShowOutputs] = useState(false);
  const title = slide.elements.find((e) => e.type === 'title');
  const sel = slide.elements.find((e) => e.id === selectedEl);

  // Any human edit commits the draft and bumps slide_1 -> slide_2.
  const commit = (elements: SlideElement[]) =>
    onChange({ ...slide, elements, draft: false, version: slide.draft || slide.version === 1 ? Math.max(2, slide.version) : slide.version });
  const updateEl = (el: SlideElement) => commit(slide.elements.map((e) => (e.id === el.id ? el : e)));
  const add = (el: SlideElement) => {
    commit([...slide.elements, el]);
    setSelectedEl(el.id);
  };
  const remove = () => {
    if (!selectedEl) return;
    commit(slide.elements.filter((e) => e.id !== selectedEl));
    setSelectedEl(null);
  };
  const toFront = () => sel && commit([...slide.elements.filter((e) => e.id !== sel.id), sel]);

  const availableOutputs = p.notebook.cells
    .filter((c) => p.selectedCells.includes(c.id))
    .flatMap((c) => c.outputs.map((o, i) => ({ cellId: c.id, id: `${c.id}:${i}`, output: o, cellIndex: p.notebook.cells.indexOf(c) + 1 })));

  return (
    <div className="slide-editor">
      {slide.titleCandidates && slide.titleCandidates.length > 0 && (
        <TitleChooser
          candidates={slide.titleCandidates}
          current={title?.type === 'title' ? title.text : ''}
          highlight={!!slide.draft}
          onPick={(text) => {
            if (title && title.type === 'title') updateEl({ ...title, text });
            else add({ id: newId(), type: 'title', text, x: 4, y: 3, w: 92, h: 12 });
          }}
        />
      )}

      {slide.draft && (
        <div className="banner draft">
          <span>
            <strong>AI draft.</strong> Review it: pick a title, edit the content, or regenerate.
          </span>
          <div className="row">
            <button className="small primary" onClick={() => onChange({ ...slide, draft: false, version: 2 })}>Keep slide</button>
            <button className="small" disabled={p.generating} onClick={p.onRegenerate}>Regenerate</button>
            <button className="small danger" onClick={p.onDiscard}>Discard</button>
          </div>
        </div>
      )}

      {slide.link && p.changedCells.length > 0 && (
        <div className="banner stale">
          <span>
            {p.changedCells.length} linked cell{p.changedCells.length > 1 ? 's have' : ' has'} changed since this slide was made.
          </span>
          <div className="row">
            <button className="small primary" disabled={p.refreshing} onClick={p.onRefresh}>
              {p.refreshing ? 'Updating…' : 'Update slide from notebook'}
            </button>
            <button className="small" onClick={() => p.onShowCells(p.changedCells)}>Show cells</button>
          </div>
        </div>
      )}
      {p.refreshLog && (
        <div className="banner info">
          <span>Update: {p.refreshLog.join('; ')}</span>
          {p.canUndo && <button className="small" onClick={p.onUndo}>Undo update</button>}
        </div>
      )}

      <div className="toolbar">
        <button className="small" onClick={() => add({ id: newId(), type: 'bullets', bullets: ['New point'], x: 10, y: 40, w: 40, h: 25 })}>+ Bullets</button>
        <button className="small" onClick={() => add({ id: newId(), type: 'text', text: 'New text', x: 10, y: 75, w: 50, h: 10 })}>+ Text</button>
        {!title && <button className="small" onClick={() => add({ id: newId(), type: 'title', text: 'Title', x: 4, y: 3, w: 92, h: 12 })}>+ Title</button>}
        <div className="dropdown">
          <button className="small" onClick={() => setShowOutputs((v) => !v)}>+ Plot / table ▾</button>
          {showOutputs && (
            <div className="dropdown-menu">
              {availableOutputs.length === 0 && <p className="hint">Select notebook cells with outputs to insert them.</p>}
              {availableOutputs.map((o) => (
                <button
                  key={o.id}
                  className="output-pick"
                  onClick={() => {
                    setShowOutputs(false);
                    const placeholder = sel?.type === 'output' && sel.output.kind === 'text' && !sel.outputId ? sel : null;
                    const el: SlideElement = { id: placeholder?.id ?? newId(), type: 'output', output: o.output, outputId: o.id, sourceCellIds: [o.cellId], x: placeholder?.x ?? 50, y: placeholder?.y ?? 20, w: placeholder?.w ?? 45, h: placeholder?.h ?? 45 };
                    if (placeholder) updateEl(el);
                    else add(el);
                  }}
                >
                  <span>Cell {o.cellIndex}</span>
                  <div className="output-thumb"><OutputView output={o.output} compact /></div>
                </button>
              ))}
            </div>
          )}
        </div>
        <span className="sep" />
        <button className="small" disabled={!sel} onClick={toFront}>Bring to front</button>
        <button className="small danger" disabled={!sel} onClick={remove}>Remove element</button>
        {sel?.sourceCellIds?.length ? (
          <button className="small" onClick={() => p.onShowCells(sel.sourceCellIds!)}>Show source cells</button>
        ) : null}
        <span className="grow" />
        <span className="meta">
          {slide.kind === 'generated' ? 'AI-assisted' : 'manual'} · {slide.layout} · v{slide.version}
          {slide.link ? ' · linked' : ''}
        </span>
        {slide.link && !slide.draft && (
          <button className="small" disabled={p.generating} onClick={p.onRegenerate} title="Run the AI pipeline again on the same linked cells">
            Regenerate with AI
          </button>
        )}
      </div>

      <SlideCanvas slide={slide} editable selectedEl={selectedEl} onSelectEl={setSelectedEl} onChangeEl={updateEl} />
      <p className="hint">Drag elements to move them; select one and drag its corner to resize; double-click text to edit (one bullet per line).</p>
    </div>
  );
}
