// The code editor (code): shows the segmented program, receives direct edits (process 6),
// and shows the code side of the highlight_view (process 5).
import { useEffect, useRef } from 'react';
import { EditorView, basicSetup } from 'codemirror';
import { python } from '@codemirror/lang-python';
import { Compartment, EditorState, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet } from '@codemirror/view';

export interface CodeDecoSpec {
  active: { from: number; to: number } | null;
  scored: { line: number; score: number }[];
}

const setSpec = StateEffect.define<CodeDecoSpec>();
const MARKER_RE = /^#\s*@block\b/;

function build(state: EditorState, spec: CodeDecoSpec): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const scored = new Map(spec.scored.map((s) => [s.line, s.score]));
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const classes: string[] = [];
    const attrs: Record<string, string> = {};
    if (MARKER_RE.test(line.text)) classes.push('cm-block-marker');
    if (spec.active && n >= spec.active.from && n <= spec.active.to) classes.push('cm-active-segment');
    const sc = scored.get(n);
    if (sc !== undefined) {
      classes.push('cm-hl');
      attrs.style = `background: rgba(255, 196, 0, ${0.15 + 0.5 * sc})`;
      attrs.title = `relevance ${sc.toFixed(2)}`;
    }
    if (classes.length) b.add(line.from, line.from, Decoration.line({ class: classes.join(' '), attributes: attrs }));
  }
  return b.finish();
}

const specField = StateField.define<CodeDecoSpec>({
  create: () => ({ active: null, scored: [] }),
  update: (v, tr) => {
    for (const e of tr.effects) if (e.is(setSpec)) return e.value;
    return v;
  },
});

const decoField = StateField.define<DecorationSet>({
  create: (s) => build(s, s.field(specField)),
  update: (deco, tr) => (tr.docChanged || tr.effects.some((e) => e.is(setSpec)) ? build(tr.state, tr.state.field(specField)) : deco),
  provide: (f) => EditorView.decorations.from(f),
});

export function CodeEditor({ value, onChange, spec, readOnly }: { value: string; onChange: (v: string) => void; spec: CodeDecoSpec; readOnly: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const pending = useRef<number | undefined>(undefined);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const ro = useRef(new Compartment());

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          python(),
          ro.current.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
          specField,
          decoField,
          EditorView.updateListener.of((u) => {
            if (!u.docChanged || !u.transactions.some((t) => t.isUserEvent('input') || t.isUserEvent('delete') || t.isUserEvent('move') || t.isUserEvent('undo') || t.isUserEvent('redo'))) return;
            window.clearTimeout(pending.current);
            pending.current = window.setTimeout(() => {
              pending.current = undefined;
              onChangeRef.current(u.state.doc.toString());
            }, 700);
          }),
          EditorView.domEventHandlers({
            blur: (_e, vw) => {
              if (pending.current !== undefined) {
                window.clearTimeout(pending.current);
                pending.current = undefined;
                onChangeRef.current(vw.state.doc.toString());
              }
            },
          }),
        ],
      }),
    });
    view.current = v;
    return () => { window.clearTimeout(pending.current); v.destroy(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // External updates (model output, tree edits) replace the document unless the user has pending edits.
  useEffect(() => {
    const v = view.current;
    if (!v || pending.current !== undefined) return;
    const cur = v.state.doc.toString();
    if (cur === value) return;
    const head = Math.min(v.state.selection.main.head, value.length);
    v.dispatch({ changes: { from: 0, to: cur.length, insert: value }, selection: { anchor: head } });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: setSpec.of(spec) });
    const first = spec.scored[0]?.line ?? spec.active?.from;
    const v = view.current;
    if (v && first && first <= v.state.doc.lines && !v.hasFocus) {
      v.dispatch({ effects: EditorView.scrollIntoView(v.state.doc.line(first).from, { y: 'center' }) });
    }
  }, [spec]);

  useEffect(() => {
    view.current?.dispatch({ effects: ro.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]) });
  }, [readOnly]);

  return <div className="code-editor" ref={host} />;
}
