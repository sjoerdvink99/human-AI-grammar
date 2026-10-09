// A prompt block's text field with inline completion (process 3) and
// phrase selection for semantic highlighting (process 5).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { useStore } from '../store.ts';
import { serializeTree } from '../tool1/serialize.ts';
import { hasCode, programText } from '../tool1/program.ts';
import type { Mark } from '../tool1/highlight.ts';

const COMPLETE_DELAY = 800;
const SELECT_DELAY = 450;

function renderMarked(text: string, marks: Mark[] | undefined) {
  if (!marks?.length) return text;
  const out: React.ReactNode[] = [];
  let pos = 0;
  marks.forEach((m, i) => {
    if (m.start < pos) return;
    out.push(text.slice(pos, m.start));
    const alpha = 0.18 + 0.5 * m.score;
    out.push(
      <mark key={i} className={m.selected ? 'hl selected' : 'hl'} style={{ background: `rgba(255, 196, 0, ${alpha})` }}>
        {text.slice(m.start, m.end)}
      </mark>,
    );
    pos = m.end;
  });
  out.push(text.slice(pos));
  return out;
}

export function BlockEditor({ blockId }: { blockId: string }) {
  const text = useStore((s) => s.tree.blocks[blockId]?.text ?? '');
  const marks = useStore((s) => s.highlight?.blockMarks[blockId]);
  const busy = useStore((s) => s.busy);
  const { editText, acceptCompletion, setActive, addSibling, indent, outdent, moveBlock, updateCode, matchPhrase, clearHighlight } = useStore.getState();

  const ta = useRef<HTMLTextAreaElement>(null);
  const [ghost, setGhost] = useState('');
  const [completing, setCompleting] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const selTimer = useRef<number | undefined>(undefined);
  const abort = useRef<AbortController | null>(null);

  const cancelCompletion = () => {
    window.clearTimeout(timer.current);
    abort.current?.abort();
    abort.current = null;
    setGhost('');
    setCompleting(false);
  };

  useEffect(() => () => { cancelCompletion(); window.clearTimeout(selTimer.current); }, []);

  const focusMe = useStore((s) => s.focusId === blockId);
  useEffect(() => {
    if (!focusMe || !ta.current) return;
    const el = ta.current;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    useStore.setState({ focusId: null });
  }, [focusMe]);

  // auto-grow
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${el.scrollHeight}px`;
  }, [text, ghost]);

  // ── Process 3: [model generate]~ completion while typing ──
  const scheduleCompletion = (value: string, caret: number) => {
    cancelCompletion();
    if (caret !== value.length || value.trim().length < 3) return;
    timer.current = window.setTimeout(async () => {
      const { tree, code } = useStore.getState();
      const ser = serializeTree(tree);
      const ctrl = (abort.current = new AbortController());
      setCompleting(true);
      try {
        const res = await api.complete(
          { generationPrompt: ser.text, program: hasCode(code) ? programText(tree, code).text : '', block: ser.idToIndex[blockId], prefix: value },
          ctrl.signal,
        );
        const el = ta.current;
        if (!ctrl.signal.aborted && el && el.value === value && document.activeElement === el && el.selectionStart === value.length) setGhost(res.completion);
      } catch { /* completion is best-effort */ }
      finally { if (abort.current === ctrl) setCompleting(false); }
    }, COMPLETE_DELAY);
  };

  // ── Process 5: [human select] a phrase ──
  const onSelect = () => {
    window.clearTimeout(selTimer.current);
    const el = ta.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    if (b - a < 2) return;
    selTimer.current = window.setTimeout(() => {
      if (el.selectionStart !== a || el.selectionEnd !== b) return;
      const phrase = el.value.slice(a, b);
      if (phrase.trim().length >= 2) void matchPhrase(blockId, phrase, a);
    }, SELECT_DELAY);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab' && ghost) {
      // ── Process 3: [human modify] accept the inline suggestion → [model modify]~
      e.preventDefault();
      const next = text + ghost;
      cancelCompletion();
      void acceptCompletion(blockId, next);
      return;
    }
    if (e.key === 'Escape') { cancelCompletion(); clearHighlight(); return; }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); cancelCompletion(); void updateCode(); return; }
    if (e.altKey && e.key === 'Enter') { e.preventDefault(); addSibling(blockId); return; }
    if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); indent(blockId); return; }
    if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); outdent(blockId); return; }
    if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); moveBlock(blockId, -1); return; }
    if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); moveBlock(blockId, 1); return; }
  };

  return (
    <div className="block-editor">
      <div className="mirror" aria-hidden>
        {renderMarked(text, marks)}
        {ghost && <span className="ghost">{ghost}</span>}
        {'​'}
      </div>
      <textarea
        ref={ta}
        value={text}
        rows={1}
        spellCheck={false}
        disabled={false}
        placeholder="Describe a step… (natural language, optional `code`)"
        data-block-id={blockId}
        onFocus={() => setActive(blockId)}
        onBlur={cancelCompletion}
        onChange={(e) => { editText(blockId, e.target.value); scheduleCompletion(e.target.value, e.target.selectionStart); }}
        onSelect={onSelect}
        onKeyDown={onKeyDown}
      />
      {(ghost || completing) && (
        <div className="ghost-hint">{completing && !ghost ? 'suggesting…' : busy ? '' : 'Tab to accept · Esc to dismiss'}</div>
      )}
    </div>
  );
}
