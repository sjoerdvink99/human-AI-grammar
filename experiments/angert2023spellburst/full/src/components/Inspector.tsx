/** Right-hand panel for the current selection in the exploration graph. */
import { useEffect, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { SketchFrame } from './SketchFrame.tsx';
import { PromptBox, type PromptMode } from './PromptBox.tsx';
import { Controls } from './Controls.tsx';
import type { History } from '../types.ts';
import { KIND_LABEL, REGENERABLE } from '../history.ts';

interface Props {
  history: History;
  selectedIds: string[];
  selectedOperatorId: string | null;
  runtimeErrors: Record<string, string | null>;
  onRuntimeError: (id: string, err: string | null) => void;
  onPrompt: (sourceId: string, mode: PromptMode, prompt: string) => void;
  onCodeChange: (id: string, code: string) => void;
  onRename: (id: string, title: string) => void;
  onDuplicate: (id: string, mode: 'duplicate' | 'branch') => void;
  onDelete: (id: string) => void;
  onMerge: (ids: string[]) => void;
  onCompare: (ids: string[]) => void;
  onRegenerate: (operatorId: string) => void;
  onSelect: (ids: string[]) => void;
}

const EXTENSIONS = [javascript()];

/** Process 9: direct code editing; the iframe reloads after each (debounced) edit. */
function CodeEditor({ code, onChange }: { code: string; onChange: (c: string) => void }) {
  const [local, setLocal] = useState(code);
  useEffect(() => setLocal(code), [code]);
  useEffect(() => {
    if (local === code) return;
    const t = setTimeout(() => onChange(local), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local]);
  return (
    <CodeMirror
      value={local}
      extensions={EXTENSIONS}
      onChange={setLocal}
      basicSetup={{ foldGutter: false }}
      className="code-editor"
    />
  );
}

export function Inspector(p: Props) {
  const { history } = p;

  if (p.selectedOperatorId && history.operators[p.selectedOperatorId]) {
    const op = history.operators[p.selectedOperatorId];
    const result = history.sketches[op.resultId];
    const canRegen = REGENERABLE.includes(op.kind) && op.sourceIds.every((id) => history.sketches[id]);
    return (
      <aside className="inspector">
        <h3>Operator · {KIND_LABEL[op.kind]}</h3>
        {op.prompt && (
          <section>
            <h4>{op.kind === 'merge' ? 'Merge instruction (model)' : 'Prompt'}</h4>
            <p className="prompt-text">{op.prompt}</p>
          </section>
        )}
        <section>
          <h4>Inputs</h4>
          {op.sourceIds.map((id) => (
            <button key={id} className="link" onClick={() => p.onSelect([id])}>
              {history.sketches[id]?.title ?? '(deleted)'}
            </button>
          ))}
          <h4>Output</h4>
          {result && (
            <button className="link" onClick={() => p.onSelect([result.id])}>
              {result.title} {result.status !== 'ready' && `(${result.status})`}
            </button>
          )}
        </section>
        {REGENERABLE.includes(op.kind) && (
          <section>
            <button
              className="primary"
              disabled={!canRegen || result?.status === 'generating'}
              onClick={() => p.onRegenerate(op.id)}
            >
              ↻ Regenerate output
            </button>
            <p className="muted small">
              Reruns this operator on its inputs and replaces only the connected output sketch; descendants are not
              regenerated.
            </p>
          </section>
        )}
      </aside>
    );
  }

  const selected = p.selectedIds.map((id) => history.sketches[id]).filter(Boolean);

  if (selected.length >= 2) {
    const ready = selected.every((s) => s.status === 'ready');
    return (
      <aside className="inspector">
        <h3>{selected.length} sketches selected</h3>
        <ul className="selected-list">
          {selected.map((s) => (
            <li key={s.id}>{s.title}</li>
          ))}
        </ul>
        <section className="button-col">
          <button className="primary" disabled={!ready} onClick={() => p.onMerge(selected.map((s) => s.id))}>
            ⊕ Merge into new sketch
          </button>
          <button disabled={!ready} onClick={() => p.onCompare(selected.map((s) => s.id))}>
            ⇄ Compare (diff)
          </button>
        </section>
        <p className="muted small">Shift/⌘-click sketches to change the selection.</p>
      </aside>
    );
  }

  if (selected.length === 1) {
    const s = selected[0];
    const err = p.runtimeErrors[s.id];
    return (
      <aside className="inspector" key={s.id}>
        <input className="title-input" value={s.title} onChange={(e) => p.onRename(s.id, e.target.value)} />
        {s.status === 'generating' && (
          <p className="muted">
            <span className="spinner small" /> Generating…
          </p>
        )}
        {s.status === 'failed' && <p className="error-text">Generation failed: {s.error}</p>}
        {s.status === 'ready' && (
          <>
            <div className="inspector-preview">
              <SketchFrame code={s.code} width={340} onError={(e) => p.onRuntimeError(s.id, e)} />
            </div>
            {err && <p className="error-text">Runtime error: {err}</p>}
            <PromptBox
              sourceCode={s.code}
              busy={false}
              onSubmit={(mode, prompt) => p.onPrompt(s.id, mode, prompt)}
            />
            <Controls
              key={s.id}
              code={s.code}
              semanticMap={s.semanticMap}
              onCodeChange={(c) => p.onCodeChange(s.id, c)}
            />
            <section>
              <h4>Code</h4>
              <CodeEditor code={s.code} onChange={(c) => p.onCodeChange(s.id, c)} />
            </section>
          </>
        )}
        <section className="button-row">
          <button disabled={s.status !== 'ready'} onClick={() => p.onDuplicate(s.id, 'duplicate')} title="Separate copy">
            ⧉ Duplicate
          </button>
          <button disabled={s.status !== 'ready'} onClick={() => p.onDuplicate(s.id, 'branch')} title="Connected copy">
            ⑂ Branch
          </button>
          <button
            className="danger"
            onClick={() => {
              if (confirm(`Delete “${s.title}”? Its children are reconnected to its parent.`)) p.onDelete(s.id);
            }}
          >
            🗑 Delete
          </button>
        </section>
      </aside>
    );
  }

  return (
    <aside className="inspector">
      <h3>Nothing selected</h3>
      <p className="muted">
        Click a sketch to modify it, edit its code, or adjust its sliders. Shift/⌘-click a second sketch to merge or
        compare. Click an operator (the small boxes on the edges) to see its prompt or regenerate its output.
      </p>
    </aside>
  );
}
