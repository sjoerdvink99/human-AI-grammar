import { useEffect, useState } from 'react';
import type { QAResult, SpacePage } from '../../../shared/types';
import { api, useJob } from '../api';
import { Empty, Progress } from '../components';

/** Process 2: question -> answer + source links */
export default function AskPanel({ pages, openPage }: { pages: SpacePage[]; openPage: (id: string) => void }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<QAResult[]>([]);
  const job = useJob<QAResult>();
  useEffect(() => {
    api<QAResult[]>('/api/space/qa').then(setHistory);
  }, []);

  const ask = async (q = question) => {
    const r = await job.run('/api/space/ask', { question: q });
    if (r) {
      setHistory((h) => [r, ...h]);
      setQuestion('');
    }
  };

  return (
    <div className="panel">
      <form className="ask" onSubmit={(e) => { e.preventDefault(); if (question.trim()) ask(); }}>
        <input placeholder={pages.length ? 'Ask a question about this space…' : 'Add pages to the space first'} value={question} onChange={(e) => setQuestion(e.target.value)} disabled={!pages.length} />
        <button className="primary" disabled={job.running || !question.trim()}>Ask</button>
      </form>
      <Progress {...job} />
      {!history.length && !job.running && <Empty>Answers cite the pages they come from.</Empty>}
      {history.map((r) => (
        <div key={r.id} className="qa">
          <div className="qa-q">{r.question}</div>
          <div className="qa-a">{renderCited(r)}</div>
          {!r.grounded && <div className="warn small">No sources were cited — treat this answer with care.</div>}
          {!!r.sourceLinks.length && (
            <div className="sources">
              <span className="muted small">Sources</span>
              {r.sourceLinks.map((s) => (
                <button key={s.n} className="source" title={s.snippet} onClick={() => openPage(s.pageId)}>
                  [{s.n}] {s.pageTitle}
                </button>
              ))}
            </div>
          )}
          <div className="row">
            <button className="small" disabled={job.running} onClick={() => ask(r.question)}>Regenerate</button>
            <details>
              <summary className="small muted">Retrieved passages ({r.retrievedChunks.length})</summary>
              {r.retrievedChunks.map((c, i) => (
                <div key={c.id} className="chunk"><strong>[{i + 1}] {c.pageTitle}</strong><p>{c.text}</p></div>
              ))}
            </details>
          </div>
        </div>
      ))}
    </div>
  );
}

function renderCited(r: QAResult) {
  return r.answer.split(/(\[\d+\])/g).map((part, i) => {
    const m = part.match(/^\[(\d+)\]$/);
    if (!m) return <span key={i}>{part}</span>;
    const link = r.sourceLinks.find((s) => s.n === Number(m[1]));
    return link ? <sup key={i} className="cite" title={`${link.pageTitle}: ${link.snippet}`}>[{m[1]}]</sup> : <span key={i}>{part}</span>;
  });
}
