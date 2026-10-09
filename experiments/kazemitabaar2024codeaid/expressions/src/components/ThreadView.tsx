// general_thread view with follow-ups (processes 12, 13, 23) and usefulness feedback (process 14).
import { useState } from 'react';
import type { Thread, UsefulnessFeedback } from '../../shared/types.ts';
import { ErrorBox, Markdown, Spinner, post } from '../lib.tsx';

interface Props {
  thread: Thread;
  onThread: (t: Thread) => void;
  suggestions?: string[]; // general_followup_suggestions_v2_1 (v2 only)
  renderFirstAnswer?: (answer: string) => React.ReactNode; // v1 renders keyword-highlighted answer
  children?: React.ReactNode; // extra panels shown under the first answer (pseudocode, docs)
}

export function ThreadView({ thread, onThread, suggestions = [], renderFirstAnswer, children }: Props) {
  const [question, setQuestion] = useState(''); // followup_question or selected_followup_question_1/_2
  const [fromSuggestion, setFromSuggestion] = useState(false);
  const [suggestionsUsed, setSuggestionsUsed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask() {
    if (!question.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const r = await post<{ thread: Thread }>('/api/followup', { thread, question, suggested: fromSuggestion });
      onThread(r.thread);
      if (fromSuggestion) setSuggestionsUsed(true);
      setQuestion('');
      setFromSuggestion(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="thread">
      {thread.turns.map((t, i) => (
        <div key={i} className="turn">
          <div className="turn-q"><span className="who">You</span>{t.question}{t.kind === 'suggested_followup' && <span className="tag">suggested</span>}</div>
          <div className="turn-a">
            <span className="who">Assistant</span>
            {i === 0 && renderFirstAnswer ? renderFirstAnswer(t.answer) : <Markdown text={t.answer} />}
            {i === 0 && children}
            {thread.system === 'v2' && <Feedback threadId={thread.id} turnIndex={i} />}
          </div>
        </div>
      ))}

      {thread.system === 'v2' && suggestions.length > 0 && !suggestionsUsed && (
        <div className="suggestions">
          <div className="panel-title">Suggested follow-ups</div>
          <div className="chips">
            {suggestions.map((s) => (
              <button key={s} className="chip" onClick={() => { setQuestion(s); setFromSuggestion(true); }}>{s}</button>
            ))}
          </div>
        </div>
      )}

      <div className="followup">
        <textarea
          rows={2}
          value={question}
          placeholder="Ask a follow-up question…"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) ask(); }}
        />
        <div className="row">
          {fromSuggestion && <span className="hint">Editing a suggested question — change it as you like.</span>}
          <button className="primary" disabled={loading || !question.trim()} onClick={ask}>Ask follow-up</button>
        </div>
        {loading && <Spinner label="Thinking…" />}
        <ErrorBox error={error} onRetry={ask} />
      </div>
    </div>
  );
}

function Feedback({ threadId, turnIndex }: { threadId: string; turnIndex: number }) {
  const [rating, setRating] = useState<UsefulnessFeedback['rating'] | null>(null);
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState(false);

  async function send(r: UsefulnessFeedback['rating'], c = comment) {
    setRating(r);
    const fb: UsefulnessFeedback = { threadId, turnIndex, rating: r, comment: c };
    await post('/api/v2/feedback', fb).catch(() => undefined);
    setSent(true);
  }

  return (
    <div className="feedback">
      <span className="hint">Was this helpful?</span>
      <button className={`icon ${rating === 'helpful' ? 'active' : ''}`} onClick={() => send('helpful')} aria-label="Helpful">👍</button>
      <button className={`icon ${rating === 'not_helpful' ? 'active' : ''}`} onClick={() => send('not_helpful')} aria-label="Not helpful">👎</button>
      {rating && (
        <>
          <input value={comment} placeholder="Optional comment" onChange={(e) => { setComment(e.target.value); setSent(false); }} />
          <button className="link" disabled={sent} onClick={() => send(rating)}>{sent ? 'Saved' : 'Save comment'}</button>
        </>
      )}
    </div>
  );
}
