// Process 2: a reader opens the completed document and chooses who they are (reader_role).
import { useEffect, useState } from 'react';
import { READER_ROLES, READER_ROLE_NAMES, type ProcessSchema, type ReaderRole } from '../../shared/types';
import { api } from '../api';
import { AnnotatedDocument } from './AnnotatedDocument';
import { Legend, SummaryBar } from './Legend';

const ROLE_BLURB: Record<ReaderRole, string> = {
  teacher: 'The whole process: AI text, prompts, regenerations, revisions, discarded suggestions and the kind of AI help.',
  academic_reviewer: 'Provenance of the submitted text: which passages are AI-written, how much they were revised, what they replaced.',
  general_reader: 'Which passages were written with AI, and the prompts behind them.',
};

export function useProcessSchema(docId: string, role: ReaderRole | null) {
  const [schema, setSchema] = useState<ProcessSchema | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!role) return;
    let live = true;
    setLoading(true);
    setError('');
    api
      .visualize(docId, role)
      .then((s) => live && setSchema(s))
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [docId, role]);
  return { schema, setSchema, loading, error };
}

export function RolePicker({ role, onPick }: { role: ReaderRole | null; onPick: (r: ReaderRole) => void }) {
  return (
    <div className="role-picker" role="radiogroup" aria-label="Reader role">
      {READER_ROLES.map((r) => (
        <button key={r} role="radio" aria-checked={role === r} className={role === r ? 'on' : ''} onClick={() => onPick(r)}>
          {READER_ROLE_NAMES[r]}
        </button>
      ))}
    </div>
  );
}

export function ReaderView({ docId }: { docId: string }) {
  const initial = new URLSearchParams(location.hash.split('?')[1]).get('role') as ReaderRole | null;
  const [role, setRole] = useState<ReaderRole | null>(READER_ROLES.includes(initial as ReaderRole) ? initial : null);
  const { schema, loading, error } = useProcessSchema(docId, role);

  if (!role) {
    return (
      <div className="page role-gate">
        <a href="#/" className="back">← Documents</a>
        <h1>Who is reading?</h1>
        <p className="muted">The marks on the document show different levels of detail for each audience.</p>
        <div className="role-cards">
          {READER_ROLES.map((r) => (
            <button key={r} className="role-card" onClick={() => setRole(r)}>
              <strong>{READER_ROLE_NAMES[r]}</strong>
              <span>{ROLE_BLURB[r]}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="reader">
      <header className="topbar">
        <a href="#/" className="back">← Documents</a>
        <span className="muted">Reading as</span>
        <RolePicker role={role} onPick={setRole} />
        <a href={`#/write/${docId}`} className="button">Edit</a>
      </header>
      <div className="reader-body">
        <main className="paper reading">
          {error && <p className="error">{error}</p>}
          {loading && <p className="loading">Preparing the process view{role !== 'general_reader' ? ' (classifying the kinds of AI help)…' : '…'}</p>}
          {schema && schema.role === role && !loading && <AnnotatedDocument schema={schema} mode="read" />}
        </main>
        <aside className="reader-side">
          {schema && !loading && <SummaryBar schema={schema} />}
          <Legend role={role} />
        </aside>
      </div>
    </div>
  );
}
