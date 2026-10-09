// Process 4: [tool extract] feedback_text, [human evaluate] rating.
// Process 5: [tool extract] feedback_for_reply, [human specify] reply, thread shown below (feedback_thread).
import { useState } from 'react';
import type { LocatedAnnotation, PageRect, Rating } from '../types';

interface Props {
  annotation: LocatedAnnotation;
  anchor: PageRect;
  onRate: (r: Rating) => void;
  onReply: (text: string) => void;
  onClose: () => void;
}

export function FeedbackPopover({ annotation: a, anchor, onRate, onReply, onClose }: Props) {
  const [reply, setReply] = useState('');
  const below = anchor.y < 0.7;
  const style: React.CSSProperties = {
    left: `${Math.min(Math.max(anchor.x, 0.02), 0.5) * 100}%`,
    ...(below ? { top: `${(anchor.y + anchor.h) * 100 + 0.6}%` } : { bottom: `${(1 - anchor.y) * 100 + 0.6}%` }),
  };

  return (
    <div className="popover" style={style} onPointerDown={(e) => e.stopPropagation()}>
      <header>
        <span className="tag">AI · {a.purpose}</span>
        <button className="icon" onClick={onClose} aria-label="Close">×</button>
      </header>
      <p className="feedback-text">{a.feedback}</p>
      {a.match === 'fuzzy' && (
        <p className="muted small">Approximate location ({Math.round(a.matchScore * 100)}% match) for: “{a.sentence}”</p>
      )}
      <div className="rating">
        <button className={`rate accept ${a.rating === 'accept' ? 'on' : ''}`} onClick={() => onRate('accept')}>✓ Accept</button>
        <button className={`rate helpful ${a.rating === 'helpful' ? 'on' : ''}`} onClick={() => onRate('helpful')}>★ Helpful</button>
        <button className="rate reject" onClick={() => onRate('reject')}>✕ Reject</button>
      </div>
      {a.replies.length > 0 && (
        <ul className="thread">
          {a.replies.map((r) => (
            <li key={r.id}><span className="muted small">You · {new Date(r.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><p>{r.text}</p></li>
          ))}
        </ul>
      )}
      <form className="reply" onSubmit={(e) => { e.preventDefault(); onReply(reply); setReply(''); }}>
        <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply to this comment…" />
        <button type="submit" disabled={!reply.trim()}>Reply</button>
      </form>
    </div>
  );
}
