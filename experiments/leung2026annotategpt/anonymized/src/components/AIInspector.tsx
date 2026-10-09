// Processes 4 and 5 on a selected AI annotation (r18 / r22):
//   extract r19 / r23 (text), evaluate r20 (accept / reject), specify r24 (note) -> compose r25.
import { useEffect, useState } from 'react';
import type { AIAnnotation, Purpose } from '../types';

interface Props {
  ann: AIAnnotation;
  purpose?: Purpose;
  onEvaluate: (verdict: 'accepted' | 'rejected') => void;
  onNote: (note: string) => void;
  onClose: () => void;
}

export function AIInspector({ ann, purpose, onEvaluate, onNote, onClose }: Props) {
  const [note, setNote] = useState('');
  useEffect(() => setNote(''), [ann.id]);
  return (
    <section className="panel ai-panel">
      <header className="panel-head">
        <h3>AI annotation <span className={`status status-${ann.status}`}>{ann.status}</span></h3>
        <button className="ghost" onClick={onClose} aria-label="Close">×</button>
      </header>
      <p className="muted small">Page {ann.page} · {ann.markType} · purpose: <strong>{purpose?.text}</strong></p>
      <blockquote className="quote">{ann.quote}</blockquote>
      {ann.reason && <p className="reason">{ann.reason}</p>}
      <div className="row gap">
        <button className={`accept ${ann.status === 'accepted' ? 'on' : ''}`} onClick={() => onEvaluate('accepted')}>✓ Accept</button>
        <button className={`reject ${ann.status === 'rejected' ? 'on' : ''}`} onClick={() => onEvaluate('rejected')}>✕ Reject</button>
      </div>
      <label className="field-label">Add a note to this passage</label>
      <textarea rows={3} value={note} placeholder="Your comment…" onChange={(e) => setNote(e.target.value)} />
      <button
        disabled={!note.trim()}
        onClick={() => {
          onNote(note.trim());
          setNote('');
        }}
      >
        Save note
      </button>
    </section>
  );
}
