import { useState } from 'react';
import { api } from './api';
import { Skeleton } from './Explore';

interface QA { question: string; answer?: string; sources?: string[]; error?: string }

/** Process 2: human specifies question_1 → model_1 generates answer_1 from heritage_knowledge_1. */
export function Ask() {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<QA[]>([]);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (q.length < 2 || busy) return;
    setBusy(true);
    setQuestion('');
    setHistory((h) => [{ question: q }, ...h]);
    try {
      const r = await api<{ answer: string; sources: string[] }>('/api/ask', { question: q });
      setHistory((h) => h.map((x, i) => (i === 0 ? { ...x, ...r } : x)));
    } catch (err) {
      setHistory((h) => h.map((x, i) => (i === 0 ? { ...x, error: (err as Error).message } : x)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ask">
      <h3>Ask about the diaolou</h3>
      <form onSubmit={submit}>
        <textarea
          value={question}
          placeholder="e.g. Why do the towers have turrets at the corners?"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) submit(e);
          }}
          rows={3}
        />
        <button type="submit" disabled={busy || question.trim().length < 2}>{busy ? 'Thinking…' : 'Ask'}</button>
      </form>
      <div className="qa-list">
        {history.map((qa, i) => (
          <div className="qa" key={history.length - i}>
            <div className="q">{qa.question}</div>
            {qa.error ? <div className="error">{qa.error}</div> : qa.answer ? (
              <div className="a">
                {qa.answer}
                {!!qa.sources?.length && <div className="sources">Sources: {qa.sources.join(', ')}</div>}
              </div>
            ) : <Skeleton lines={3} />}
          </div>
        ))}
      </div>
    </div>
  );
}
