import { useEffect, useState } from 'react';
import type { PageSummary, SpacePage } from '../../../shared/types';
import { api } from '../api';

export default function PagesPanel(props: {
  page: SpacePage | null;
  summary: PageSummary | null;
  onSaved: (p: SpacePage) => void;
  onDeleted: () => void;
  onSummarize: (id: string) => void;
  summarizing: boolean;
}) {
  const { page, summary } = props;
  const [editing, setEditing] = useState(!page);
  const [title, setTitle] = useState(page?.title ?? '');
  const [body, setBody] = useState(page?.body ?? '');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setEditing(!page);
    setTitle(page?.title ?? '');
    setBody(page?.body ?? '');
    setErr(null);
  }, [page?.id]);

  const save = async () => {
    try {
      const p = await api<SpacePage>('/api/space/pages', { body: { id: page?.id, title, body } });
      setEditing(false);
      props.onSaved(p);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  if (editing)
    return (
      <div className="panel">
        <input className="title-input" placeholder="Page title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea className="body-input" placeholder="Page content (Markdown or plain text)" value={body} onChange={(e) => setBody(e.target.value)} />
        {err && <div className="error">{err}</div>}
        <div className="row">
          <button className="primary" onClick={save}>Save page</button>
          {page && <button onClick={() => setEditing(false)}>Cancel</button>}
        </div>
      </div>
    );
  if (!page) return null;
  const outdated = summary && summary.createdAt < page.updatedAt;
  return (
    <div className="panel">
      <div className="row between">
        <h1>{page.title}</h1>
        <div className="row">
          <button onClick={() => setEditing(true)}>Edit</button>
          <button
            className="danger"
            onClick={async () => {
              if (!confirm(`Delete "${page.title}"?`)) return;
              await api(`/api/space/pages/${page.id}`, { method: 'DELETE' });
              props.onDeleted();
            }}
          >
            Delete
          </button>
        </div>
      </div>
      <div className="summary-card">
        <div className="row between">
          <strong>AI summary</strong>
          <button className="small" disabled={props.summarizing} onClick={() => props.onSummarize(page.id)}>
            {summary ? 'Regenerate' : 'Summarize'}
          </button>
        </div>
        {summary ? <p>{summary.summary}</p> : <p className="muted">No summary yet.</p>}
        {outdated && <p className="muted small">The page changed after this summary was written.</p>}
      </div>
      <article className="page-body">{page.body}</article>
    </div>
  );
}
