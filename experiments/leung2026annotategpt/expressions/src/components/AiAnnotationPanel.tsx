// Processes 4 and 5: the selected AI annotation's feedback text, rating (human evaluate),
// and reply thread (human specify -> tool compose).
import { useState } from 'react';
import type { LocatedAnnotation, Purpose, Rating } from '../types';

interface Props {
  annotation: LocatedAnnotation;
  purpose: Purpose | undefined;
  onRate: (r: Rating | undefined) => void;
  onReply: (text: string) => void;
  onClose: () => void;
}

export default function AiAnnotationPanel({ annotation: a, purpose, onRate, onReply, onClose }: Props) {
  const [reply, setReply] = useState('');
  const send = () => {
    if (!reply.trim()) return;
    onReply(reply.trim());
    setReply('');
  };
  return (
    <section className="panel-section">
      <header className="panel-head">
        <h2>
          <span className="swatch" style={{ background: purpose?.color }} /> AI annotation
        </h2>
        <button className="link" onClick={onClose}>Close</button>
      </header>
      {purpose && <p className="muted small">For: {purpose.text}</p>}
      <blockquote className="annotated-text">{a.quote}</blockquote>

      <div className="rating">
        <span>Useful?</span>
        <button className={a.rating === 'up' ? 'on' : ''} onClick={() => onRate(a.rating === 'up' ? undefined : 'up')} aria-label="Helpful">👍</button>
        <button className={a.rating === 'down' ? 'on' : ''} onClick={() => onRate(a.rating === 'down' ? undefined : 'down')} aria-label="Not helpful">👎</button>
        {a.rating === 'down' && <span className="muted small">Hidden from the page</span>}
      </div>

      <div className="thread">
        {a.thread.map((m, k) => (
          <div key={k} className={`msg ${m.author}`}>
            <div className="who">{m.author === 'ai' ? 'AI' : 'You'}</div>
            <div>{m.text}</div>
          </div>
        ))}
      </div>
      <div className="reply">
        <textarea
          rows={2}
          placeholder="Reply to this annotation…"
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(); }}
        />
        <button className="primary" disabled={!reply.trim()} onClick={send}>Reply</button>
      </div>
    </section>
  );
}
