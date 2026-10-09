// Process 1 (Capture co-writing history) and the writer side of process 5 (Annotate writing rationale).
import { useCallback, useEffect, useRef, useState } from 'react';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { $getRoot, type EditorState } from 'lexical';
import type { DocumentRecord } from '../../shared/types';
import { api } from '../api';
import { ProvenancePlugin, ProvenanceTextNode } from './ProvenanceTextNode';
import { AiPanel } from './AiPanel';
import { PreviewAnnotate } from './PreviewAnnotate';

export function WriterView({ docId }: { docId: string }) {
  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'write' | 'annotate'>('write');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty'>('saved');
  const [version, setVersion] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<{ editorState: unknown; plainText: string } | null>(null);

  useEffect(() => {
    api.get(docId).then((d) => { setDoc(d); setVersion(d.history?.version ?? 0); }).catch((e) => setError(e.message));
  }, [docId]);

  const flush = useCallback(async () => {
    if (!pending.current) return;
    const body = pending.current;
    pending.current = null;
    setSaveState('saving');
    try {
      const r = await api.save(docId, body); // -> [tool_1 extract] on the server
      setVersion(r.version);
      setSaveState(pending.current ? 'dirty' : 'saved');
    } catch (e) {
      setError((e as Error).message);
      setSaveState('dirty');
    }
  }, [docId]);

  // [human modify]: every edit is autosaved; the server versions it into editor_history
  const onChange = useCallback(
    (state: EditorState) => {
      const plainText = state.read(() => $getRoot().getTextContent());
      pending.current = { editorState: state.toJSON(), plainText };
      setSaveState('dirty');
      clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 800);
    },
    [flush],
  );

  useEffect(() => () => { clearTimeout(timer.current); void flush(); }, [flush]);

  if (error) return <div className="page"><p className="error">{error}</p><a href="#/">Back</a></div>;
  if (!doc) return <div className="page muted">Loading…</div>;

  const initialConfig = {
    namespace: 'system-x',
    nodes: [ProvenanceTextNode],
    editorState: doc.editorState ? JSON.stringify(doc.editorState) : undefined,
    onError: (e: Error) => setError(e.message),
    theme: { paragraph: 'p', text: { bold: 'b', italic: 'i', underline: 'u' } },
  };

  return (
    <div className="writer">
      <header className="topbar">
        <a href="#/" className="back">← Documents</a>
        <input
          className="title-input"
          defaultValue={doc.title}
          onBlur={(e) => e.target.value !== doc.title && api.save(docId, { title: e.target.value }).then(() => setDoc({ ...doc, title: e.target.value }))}
        />
        <nav className="tabs">
          <button className={tab === 'write' ? 'on' : ''} onClick={() => setTab('write')}>Write</button>
          <button className={tab === 'annotate' ? 'on' : ''} onClick={async () => { await flush(); setTab('annotate'); }}>Preview &amp; annotate</button>
        </nav>
        <span className={`save ${saveState}`}>{saveState === 'saved' ? `Saved · history v${version}` : saveState === 'saving' ? 'Saving…' : 'Unsaved'}</span>
        <a href={`#/read/${docId}`} className="button">Open as reader</a>
      </header>
      <LexicalComposer initialConfig={initialConfig}>
        <div className="writer-body" hidden={tab !== 'write'}>
          <div className="editor-wrap">
            <div className="paper">
              <RichTextPlugin
                contentEditable={<ContentEditable className="editor" aria-label="Document" />}
                placeholder={<div className="placeholder">Start writing, or ask the assistant on the right…</div>}
                ErrorBoundary={LexicalErrorBoundary}
              />
              <HistoryPlugin />
              <ProvenancePlugin />
              <OnChangePlugin onChange={onChange} ignoreSelectionChange />
            </div>
            <p className="hint">Text inserted from the assistant is tinted. Your edits inside it are tracked as revisions.</p>
          </div>
          <AiPanel doc={doc} />
        </div>
      </LexicalComposer>
      {tab === 'annotate' && <PreviewAnnotate docId={docId} key={version} />}
    </div>
  );
}
