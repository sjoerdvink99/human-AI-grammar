// Process 1: [human specify] prompt_1 -> [model_1 generate]~ -> ai_output_1, reviewed before it enters draft.
import { useEffect, useRef, useState } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $setSelection,
  type BaseSelection,
} from 'lexical';
import type { DocumentRecord, Interaction } from '../../shared/types';
import { api } from '../api';
import { $createProvenanceTextNode } from './ProvenanceTextNode';

interface Captured {
  selection: BaseSelection | null;
  hasRange: boolean;
}

const STATUS_TEXT = { pending: 'awaiting decision', superseded: 'regenerated', discarded: 'discarded', inserted: 'inserted' };

export function AiPanel({ doc }: { doc: DocumentRecord }) {
  const [editor] = useLexicalComposerContext();
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [interactions, setInteractions] = useState<Interaction[]>(doc.interactions);
  const [captured, setCaptured] = useState<Record<string, Captured>>({});

  const draftText = () => editor.getEditorState().read(() => $getRoot().getTextContent());

  const upsert = (it: Interaction) =>
    setInteractions((list) => (list.some((x) => x.id === it.id) ? list.map((x) => (x.id === it.id ? it : x)) : [...list, it]));

  /** reads the selection and the text just before the cursor (draft_1 context for model_1) */
  const readSelection = () => {
    const sel = $getSelection();
    if (!$isRangeSelection(sel)) return null;
    const [start] = sel.getStartEndPoints();
    const node = start.getNode();
    const block = node.getTopLevelElement() ?? (node.getParent() === $getRoot() ? null : node.getParent());
    let anchorBefore = '';
    if (block) {
      for (const t of block.getAllTextNodes()) {
        if (t.is(node)) { anchorBefore += t.getTextContent().slice(0, start.offset); break; }
        anchorBefore += t.getTextContent();
      }
    }
    return { selection: sel.clone(), contextText: sel.getTextContent(), anchorBefore, hasRange: !sel.isCollapsed() };
  };

  // remember the last selection made in the editor; focus moves to the prompt box before generating
  const lastSelection = useRef<ReturnType<typeof readSelection>>(null);
  useEffect(
    () =>
      editor.registerUpdateListener(({ editorState }) => {
        const s = editorState.read(readSelection);
        if (s) lastSelection.current = s;
      }),
    [editor],
  );

  const captureSelection = () =>
    lastSelection.current ?? { selection: null, contextText: '', anchorBefore: draftText().slice(-60), hasRange: false };

  const generate = async () => {
    if (!prompt.trim()) return;
    const cap = captureSelection();
    setBusy('new');
    setError('');
    try {
      const it = await api.prompt(doc.id, { prompt, draftText: draftText(), contextText: cap.contextText, anchorBefore: cap.anchorBefore });
      setCaptured((c) => ({ ...c, [it.id]: { selection: cap.selection, hasRange: cap.hasRange } }));
      upsert(it);
      setPrompt('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const regenerate = async (it: Interaction) => {
    setBusy(it.id);
    setError('');
    try {
      upsert(await api.regenerate(doc.id, it.id, draftText()));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const insert = async (it: Interaction, outputId: string, replace: boolean) => {
    const out = it.outputs.find((o) => o.id === outputId)!;
    const cap = captured[it.id];
    editor.update(() => {
      const saved = cap?.selection;
      const valid = $isRangeSelection(saved) && $getNodeByKey(saved.anchor.key) && $getNodeByKey(saved.focus.key);
      if (valid) {
        const sel = saved.clone();
        for (const pt of [sel.anchor, sel.focus]) {
          const max = pt.type === 'text' ? pt.getNode().getTextContentSize() : Infinity;
          if (pt.offset > max) pt.set(pt.key, max, pt.type);
        }
        // insert after the selection unless replacing it
        if (!replace) {
          const end = sel.isBackward() ? sel.anchor : sel.focus;
          const [k, o, t] = [end.key, end.offset, end.type];
          sel.anchor.set(k, o, t);
          sel.focus.set(k, o, t);
        }
        $setSelection(sel);
      } else {
        $getRoot().selectEnd();
      }
      const paragraphs = out.text.split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
      paragraphs.forEach((p, i) => {
        const sel = $getSelection();
        if (!$isRangeSelection(sel)) return;
        if (i > 0) sel.insertParagraph();
        const s2 = $getSelection();
        if ($isRangeSelection(s2)) s2.insertNodes([$createProvenanceTextNode(p, it.id, out.id)]);
      });
    });
    editor.focus();
    upsert(await api.setOutput(doc.id, it.id, out.id, 'inserted'));
  };

  const discard = async (it: Interaction, outputId: string) => upsert(await api.setOutput(doc.id, it.id, outputId, 'discarded'));

  return (
    <aside className="ai-panel">
      <h2>Writing assistant</h2>
      <p className="muted small">Select text in the document to give the assistant context, or place the cursor where the text should go.</p>
      <textarea
        value={prompt}
        placeholder="Ask the assistant… e.g. “Write an opening sentence about urban gardens” or “Make the selection more concise”"
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && generate()}
        rows={4}
      />
      <button className="primary" disabled={!!busy || !prompt.trim()} onClick={generate} onMouseDown={(e) => e.preventDefault()}>
        {busy === 'new' ? 'Generating…' : 'Ask assistant'}
      </button>
      {error && <p className="error">{error}</p>}
      <ol className="interactions">
        {[...interactions].reverse().map((it) => {
          const pending = it.outputs.find((o) => o.status === 'pending');
          const decided = it.outputs.find((o) => o.status === 'inserted' || o.status === 'discarded');
          return (
            <li key={it.id} className="interaction">
              <div className="prompt-line">“{it.prompt}”</div>
              {pending && (
                <div className="suggestion">
                  <p>{pending.text}</p>
                  <div className="row">
                    <button className="primary" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(it, pending.id, false)}>Insert</button>
                    {captured[it.id]?.hasRange && <button onMouseDown={(e) => e.preventDefault()} onClick={() => insert(it, pending.id, true)}>Replace selection</button>}
                    <button disabled={busy === it.id} onClick={() => regenerate(it)}>{busy === it.id ? 'Regenerating…' : 'Regenerate'}</button>
                    <button className="danger" onClick={() => discard(it, pending.id)}>Discard</button>
                  </div>
                </div>
              )}
              {!pending && decided && <p className="muted small clamp">{decided.text}</p>}
              <div className="muted small">
                {it.outputs.length} generation{it.outputs.length > 1 ? 's' : ''} · {it.outputs.map((o) => STATUS_TEXT[o.status]).join(', ')}
              </div>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
