import { useMemo } from 'react';

interface Props {
  transcript: string;
  editable: boolean;
  onChange: (t: string) => void;
  highlightTerms: string[]; // names of entities to highlight (source / pair)
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** transcript_1 — editable before extraction, read-only with highlighting afterwards. */
export function TranscriptView({ transcript, editable, onChange, highlightTerms }: Props) {
  const parts = useMemo(() => {
    const terms = highlightTerms.filter((t) => t.trim().length > 1);
    if (!terms.length) return null;
    const re = new RegExp(`(${terms.map(escapeRe).join('|')})`, 'gi');
    const test = new RegExp(terms.map(escapeRe).join('|'), 'i');
    // Show only sentences that mention a highlighted term, so the evidence is easy to scan.
    const sents = transcript.split(/(?<=[.!?])\s+|\n+/).filter((s) => test.test(s));
    return sents.map((s) => s.split(re));
  }, [transcript, highlightTerms]);

  if (editable) {
    return (
      <textarea
        className="transcript-edit"
        value={transcript}
        placeholder="Paste a transcript (lecture, interview, meeting, podcast…) here."
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  if (parts) {
    const lower = highlightTerms.map((t) => t.toLowerCase());
    return (
      <div className="transcript-read">
        <div className="muted small">Sentences mentioning {highlightTerms.join(' / ')} ({parts.length})</div>
        {parts.length === 0 && <p className="muted">No sentence mentions these entities verbatim.</p>}
        {parts.map((segs, i) => (
          <p key={i}>
            {segs.map((seg, j) => (lower.includes(seg.toLowerCase()) ? <mark key={j}>{seg}</mark> : <span key={j}>{seg}</span>))}
          </p>
        ))}
      </div>
    );
  }
  return <div className="transcript-read">{transcript.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}</div>;
}
