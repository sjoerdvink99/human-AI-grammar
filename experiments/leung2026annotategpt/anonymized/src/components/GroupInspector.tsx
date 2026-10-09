// Process 2 view: r9* labels, r10* crops, r11 text, r12* context, r13* suggestions, r14 specify.
import { useEffect, useState } from 'react';
import type { Analysis, Purpose } from '../types';

interface Props {
  analysis: Analysis;
  purposes: Purpose[];
  currentPurpose?: Purpose;
  onRegenerate: () => void;
  onConfirm: (text: string) => void;
  onClose: () => void;
}

export function GroupInspector({ analysis: a, purposes, currentPurpose, onRegenerate, onConfirm, onClose }: Props) {
  const [draft, setDraft] = useState('');
  useEffect(() => setDraft(''), [a.groupId]);
  useEffect(() => {
    if (!draft && a.suggestions?.length) setDraft(a.suggestions[0].purpose);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.suggestions]);

  return (
    <section className="panel">
      <header className="panel-head">
        <h3>Your annotation</h3>
        <button className="ghost" onClick={onClose} aria-label="Close">×</button>
      </header>

      <div className="chips">
        {[...new Set(a.labels.map((l) => l.label))].map((l) => (
          <span key={l} className={`chip chip-${l}`}>{l}</span>
        ))}
      </div>
      {a.crops.map((c, i) => (
        <img key={i} className="crop" src={c} alt="Cropped region of the annotation" />
      ))}
      <label className="field-label">Marked text</label>
      <blockquote className="quote">{a.markedText || <em>No text under the mark</em>}</blockquote>
      {a.context.length > 0 && (
        <>
          <label className="field-label">Context</label>
          <ul className="context">{a.context.map((c, i) => <li key={i}>{c}</li>)}</ul>
        </>
      )}

      {currentPurpose && (
        <p className="muted small">Current purpose: <strong>{currentPurpose.text}</strong></p>
      )}

      <div className="field-label row">
        <span>Why did you make this mark?</span>
        <button className="ghost small" onClick={onRegenerate} disabled={a.suggestStatus === 'loading'}>
          ↻ Regenerate
        </button>
      </div>
      {a.suggestStatus === 'loading' && <div className="loading">Interpreting your mark…</div>}
      {a.suggestStatus === 'error' && <div className="error">Could not get suggestions: {a.suggestError}</div>}
      <div className="suggestions">
        {a.suggestions?.map((s, i) => (
          <button key={i} className={`suggestion ${draft === s.purpose ? 'on' : ''}`} onClick={() => setDraft(s.purpose)}>
            <span className="s-purpose">{s.purpose}</span>
            <span className="s-expl">{s.explanation}</span>
          </button>
        ))}
      </div>
      {purposes.length > 0 && (
        <div className="reuse">
          <span className="muted small">Reuse:</span>
          {purposes.map((p) => (
            <button key={p.id} className="chip chip-btn" onClick={() => setDraft(p.text)}>{p.text}</button>
          ))}
        </div>
      )}
      <textarea
        className="purpose-input"
        rows={3}
        placeholder="Write or edit the purpose, e.g. “Mark claims stated without evidence”"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <button className="primary" disabled={!draft.trim()} onClick={() => onConfirm(draft.trim())}>
        Apply purpose &amp; find similar passages
      </button>
    </section>
  );
}
