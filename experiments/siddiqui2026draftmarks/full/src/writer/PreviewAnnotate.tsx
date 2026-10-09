// Process 5 (Annotate writing rationale): the writer clicks a process mark in the document preview
// ([human select] annotation_target_1), writes an explanation ([human generate] rationale_1), and the
// system attaches it ([tool_2 modify] -> process_schema_2) and re-renders ([tool_3 translate]).
import { useState } from 'react';
import type { ReaderRole } from '../../shared/types';
import { api } from '../api';
import { AnnotatedDocument } from '../reader/AnnotatedDocument';
import { RolePicker, useProcessSchema } from '../reader/ReaderView';
import { Legend } from '../reader/Legend';

export function PreviewAnnotate({ docId }: { docId: string }) {
  const [role, setRole] = useState<ReaderRole>('teacher');
  const [mode, setMode] = useState<'annotate' | 'read'>('annotate');
  const { schema, setSchema, loading, error } = useProcessSchema(docId, role);
  const [target, setTarget] = useState<string | null>(null); // annotation_target
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const pick = (traceId: string) => {
    setTarget(traceId);
    setDraft(schema?.traces[traceId]?.rationale ?? '');
    setSaveError('');
  };

  const save = async () => {
    if (!target) return;
    setSaving(true);
    try {
      setSchema(await api.rationale(docId, role, target, draft));
      setTarget(null);
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const t = target && schema ? schema.traces[target] : null;
  const slot = target && t ? {
    traceId: target,
    node: (
      <span className="ghost annotate-box" onMouseDown={(e) => e.stopPropagation()}>
        <span className="ghost-tag">prompt</span>“{t.prompt}”
        <textarea
          autoFocus
          rows={3}
          value={draft}
          placeholder="Why did you use, change or reject the AI text here?"
          onChange={(e) => setDraft(e.target.value)}
        />
        <span className="row">
          <button className="primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save rationale'}</button>
          <button onClick={() => setTarget(null)}>Cancel</button>
          {t.rationale && <button className="danger" onClick={() => setDraft('')}>Clear</button>}
          {saveError && <span className="error">{saveError}</span>}
        </span>
      </span>
    ),
  } : undefined;

  return (
    <div className="reader-body annotate">
      <main className="paper reading">
        <div className="annotate-bar">
          <span className="muted">Preview as</span>
          <RolePicker role={role} onPick={(r) => { setRole(r); setTarget(null); }} />
          <span className="spacer" />
          <div className="tabs small">
            <button className={mode === 'annotate' ? 'on' : ''} onClick={() => setMode('annotate')}>Annotate marks</button>
            <button className={mode === 'read' ? 'on' : ''} onClick={() => { setMode('read'); setTarget(null); }}>Try as reader</button>
          </div>
        </div>
        {mode === 'annotate' && <p className="hint">Click any mark (tape, crumbs or glue) to explain that writing decision. Readers see it as blue ghost text next to the prompt.</p>}
        {error && <p className="error">{error}</p>}
        {loading && <p className="loading">Preparing the process view…</p>}
        {schema && !loading && <AnnotatedDocument schema={schema} mode={mode} onAnnotate={pick} annotationSlot={mode === 'annotate' ? slot : undefined} />}
      </main>
      <aside className="reader-side"><Legend role={role} /></aside>
    </div>
  );
}
