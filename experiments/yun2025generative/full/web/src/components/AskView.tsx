// Process 2 view: question → answer with source_links (retrieved_chunks inspectable).
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useSpace } from '../App';
import { Prose, StatusBadge } from './common';

export default function AskView() {
  const { space, run, openPage } = useSpace();
  const [q, setQ] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), [space.chat.length]);

  const submit = async () => {
    const question = q.trim();
    if (!question) return;
    setQ('');
    await run(() => api.ask(space.id, question));
  };

  return (
    <div className="chat">
      <div className="toolbar">
        <span className="muted small">Answers use the 5 most relevant passages from the {space.pages.length} documents in this space, plus recent conversation.</span>
        {space.chat.length > 0 && <button className="ghost small" onClick={() => run(() => api.clearChat(space.id))}>Clear conversation</button>}
      </div>
      <div className="chat-log">
        {!space.chat.length && <div className="empty">Ask anything about the documents in this space.</div>}
        {space.chat.map((m) => (
          <div key={m.id} className="turn">
            <div className="bubble user">{m.question}</div>
            <div className="bubble bot">
              {m.status === 'running' && <StatusBadge status="running" label={m.retrieved ? 'writing answer…' : 'searching documents…'} />}
              {m.status === 'error' && <div className="error">{m.error}</div>}
              {m.answer && (
                <Prose
                  text={m.answer}
                  onCite={(n) => { const s = m.retrieved?.[n - 1]; if (s) openPage(s.pageId, s.excerpt); }}
                />
              )}
              {m.sources && m.sources.length > 0 && (
                <div className="sources">
                  <span className="muted small">Sources:</span>
                  {m.sources.map((s) => (
                    <button key={s.chunkId} className="chip" title={s.excerpt} onClick={() => openPage(s.pageId, s.excerpt)}>
                      {m.retrieved!.findIndex((r) => r.chunkId === s.chunkId) + 1}. {s.pageTitle}
                    </button>
                  ))}
                </div>
              )}
              {m.retrieved && m.status === 'done' && (
                <details className="retrieved">
                  <summary className="muted small">All {m.retrieved.length} retrieved passages</summary>
                  {m.retrieved.map((r, i) => (
                    <div key={r.chunkId} className="passage" onClick={() => openPage(r.pageId, r.excerpt)}>
                      <strong>[{i + 1}] {r.pageTitle}</strong> — {r.excerpt.slice(0, 280)}{r.excerpt.length > 280 ? '…' : ''}
                    </div>
                  ))}
                </details>
              )}
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <div className="composer">
        <textarea
          rows={2}
          value={q}
          placeholder={space.pages.length ? 'Ask a question about your documents…' : 'Add documents first'}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); } }}
        />
        <button className="primary" disabled={!q.trim() || !space.pages.length} onClick={submit}>Ask</button>
      </div>
    </div>
  );
}
