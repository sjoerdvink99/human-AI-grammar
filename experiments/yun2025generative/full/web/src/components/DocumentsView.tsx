// Process 1 view: space_pages with their page_summaries.
import { useState } from 'react';
import { api } from '../api';
import { useSpace } from '../App';
import { Prose, StatusBadge } from './common';

export default function DocumentsView() {
  const { space, run, openPage } = useSpace();
  const [pasting, setPasting] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const docs = await Promise.all([...files].map(async (f) => ({ title: f.name.replace(/\.[^.]+$/, ''), text: await f.text() })));
    await run(() => api.addPages(space.id, docs));
  };

  return (
    <div>
      <div className="toolbar">
        <label className="button primary">
          Upload documents
          <input type="file" multiple accept=".txt,.md,.markdown,.csv,.json,.html,.htm,text/*" hidden onChange={(e) => { void onFiles(e.target.files); e.target.value = ''; }} />
        </label>
        <button onClick={() => setPasting(!pasting)}>Paste text</button>
        <button className="ghost" onClick={() => run(() => api.addSample(space.id))}>Add sample interviews</button>
        <span className="muted small">Each added document gets an AI summary automatically.</span>
      </div>

      {pasting && (
        <div className="card paste">
          <input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <textarea placeholder="Paste document text…" rows={8} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row">
            <button className="primary" disabled={!text.trim()} onClick={async () => {
              await run(() => api.addPages(space.id, [{ title: title || 'Pasted note', text }]));
              setTitle(''); setText(''); setPasting(false);
            }}>Add to space</button>
            <button className="ghost" onClick={() => setPasting(false)}>Cancel</button>
          </div>
        </div>
      )}

      {!space.pages.length && <div className="empty">No documents yet. Upload text files, paste notes, or add the sample interviews.</div>}

      <div className="page-grid">
        {space.pages.map((p) => (
          <div key={p.id} className="card page-card">
            <div className="page-card-head">
              <button className="link title" onClick={() => openPage(p.id)}>{p.title}</button>
              <StatusBadge status={p.summaryStatus} label={p.summaryStatus === 'done' ? 'summarized' : p.summaryStatus === 'running' ? 'summarizing' : undefined} />
            </div>
            <div className="muted small">{p.text.length.toLocaleString()} chars · {p.chunks.length} chunks{p.chunks.some((c) => !c.indexed) ? ' · indexing…' : ' · indexed'}</div>
            <div className="summary">
              {p.summary ? <Prose text={p.summary} /> : p.summaryStatus === 'error' ? <div className="error">{p.summaryError}</div> : <div className="skeleton" />}
            </div>
            <div className="row">
              <button className="small" onClick={() => openPage(p.id)}>Open original</button>
              <button className="ghost small" disabled={p.summaryStatus === 'running'} onClick={() => run(() => api.resummarize(space.id, p.id))}>Regenerate summary</button>
              <button className="ghost small danger" onClick={() => confirm(`Remove "${p.title}"?`) && run(() => api.deletePage(space.id, p.id))}>Remove</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
