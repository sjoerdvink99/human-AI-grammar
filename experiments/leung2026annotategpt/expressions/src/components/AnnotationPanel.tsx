// Process 2 UI: shows what tool assign/extract/match produced, model_1's purpose options (~),
// and lets the reader specify the confirmed purpose.
import { useEffect, useState } from 'react';
import type { ExtractedAnnotation, HistoryEntry, Purpose } from '../types';

const TYPE_LABEL: Record<string, string> = {
  underline: 'Underline', strikethrough: 'Strike-through', circle: 'Circle', bracket: 'Bracket', margin_note: 'Margin note', mark: 'Mark',
};

interface Props {
  extracted: ExtractedAnnotation | null;
  historyMatches: HistoryEntry[];
  options: string[] | null;
  status: 'idle' | 'loading' | 'error';
  error: string | null;
  confirmed: Purpose | undefined;
  onRegenerate: () => void;
  onConfirm: (text: string) => void;
  onDelete: () => void;
  onClose: () => void;
}

export default function AnnotationPanel(p: Props) {
  const [choice, setChoice] = useState<number | 'custom' | null>(null);
  const [custom, setCustom] = useState('');

  useEffect(() => {
    setChoice(p.options?.length ? 0 : null);
    setCustom('');
  }, [p.options]);

  const text = choice === 'custom' ? custom.trim() : choice !== null ? p.options?.[choice] ?? '' : '';

  return (
    <section className="panel-section">
      <header className="panel-head">
        <h2>Your annotation</h2>
        <button className="link" onClick={p.onClose}>Close</button>
      </header>
      {!p.extracted ? (
        <p className="muted">Reading the ink…</p>
      ) : (
        <>
          <div className="annotation-preview">
            {p.extracted.annotationImages.map((src, k) => (
              <img key={k} src={src} alt="Annotation crop" />
            ))}
          </div>
          <div className="chips">
            {p.extracted.strokeTypes.map((t, k) => (
              <span key={k} className={`chip type-${t}`}>{TYPE_LABEL[t]}</span>
            ))}
          </div>
          <blockquote className="annotated-text">{p.extracted.annotatedText || <em>No text under the ink</em>}</blockquote>
          {p.historyMatches.length > 0 && (
            <details className="history-matches">
              <summary>{p.historyMatches.length} similar past annotation{p.historyMatches.length > 1 ? 's' : ''}</summary>
              <ul>
                {p.historyMatches.map((h) => (
                  <li key={h.id}>
                    <span className="muted">“{h.text.slice(0, 80)}{h.text.length > 80 ? '…' : ''}”</span> → {h.purpose}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      {p.confirmed && (
        <p className="confirmed">
          <span className="swatch" style={{ background: p.confirmed.color }} /> Confirmed purpose: <strong>{p.confirmed.text}</strong>
        </p>
      )}

      <h3>What was this annotation for?</h3>
      {p.status === 'loading' && (
        <div className="loading">
          <span className="spinner" /> Inferring possible purposes…
        </div>
      )}
      {p.status === 'error' && (
        <div className="error">
          {p.error} <button onClick={p.onRegenerate}>Try again</button>
        </div>
      )}
      {p.options && p.status !== 'loading' && (
        <div className="options" role="radiogroup">
          {p.options.map((o, k) => (
            <label key={k} className={`option ${choice === k ? 'chosen' : ''}`}>
              <input type="radio" checked={choice === k} onChange={() => setChoice(k)} />
              <span>{o}</span>
            </label>
          ))}
          <label className={`option ${choice === 'custom' ? 'chosen' : ''}`}>
            <input type="radio" checked={choice === 'custom'} onChange={() => setChoice('custom')} />
            <textarea
              rows={2}
              placeholder="Edit or write your own purpose…"
              value={custom}
              onFocus={() => {
                if (!custom && typeof choice === 'number') setCustom(p.options?.[choice] ?? '');
                setChoice('custom');
              }}
              onChange={(e) => { setCustom(e.target.value); setChoice('custom'); }}
            />
          </label>
          <div className="row">
            <button className="secondary" onClick={p.onRegenerate}>↻ Other suggestions</button>
            <button className="primary" disabled={!text} onClick={() => p.onConfirm(text)}>
              Confirm &amp; annotate document
            </button>
          </div>
        </div>
      )}
      <button className="link danger" onClick={p.onDelete}>Erase this ink</button>
    </section>
  );
}
