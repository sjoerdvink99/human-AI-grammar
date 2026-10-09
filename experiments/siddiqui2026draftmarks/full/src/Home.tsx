import { useEffect, useState } from 'react';
import { api, type DocSummary } from './api';

export function Home() {
  const [docs, setDocs] = useState<DocSummary[] | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');

  const refresh = () => api.list().then(setDocs).catch((e) => setError(e.message));
  useEffect(() => {
    refresh();
  }, []);

  const create = async () => {
    const doc = await api.create(title.trim() || 'Untitled document');
    location.hash = `#/write/${doc.id}`;
  };

  return (
    <div className="home">
      <header>
        <h1>System X</h1>
        <p className="sub">Write with an AI assistant. Readers see how the text was made, as marks on the page.</p>
      </header>
      <div className="new-doc">
        <input placeholder="Title of a new document" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} />
        <button className="primary" onClick={create}>New document</button>
      </div>
      {error && <p className="error">{error}</p>}
      <table className="doc-list">
        <thead>
          <tr><th>Document</th><th>Words</th><th>AI interactions</th><th>Updated</th><th /></tr>
        </thead>
        <tbody>
          {docs?.map((d) => (
            <tr key={d.id}>
              <td>{d.title}</td>
              <td>{d.words}</td>
              <td>{d.interactions}</td>
              <td>{new Date(d.updatedAt).toLocaleString()}</td>
              <td className="actions">
                <a href={`#/write/${d.id}`}>Write</a>
                <a href={`#/read/${d.id}`}>Read</a>
                <button className="link danger" onClick={async () => { if (confirm(`Delete “${d.title}”?`)) { await api.remove(d.id); refresh(); } }}>Delete</button>
              </td>
            </tr>
          ))}
          {docs && !docs.length && (
            <tr><td colSpan={5} className="muted">No documents yet.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
