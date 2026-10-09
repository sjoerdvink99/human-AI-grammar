import type { CandidateEntity, CandidateRelations } from '../../shared/types';

interface Props {
  transcript: string;
  candidateEntities: CandidateEntity[] | null;
  candidateRelations: CandidateRelations | null;
  initialEntities: string[];
  required: number;
  extracting: boolean;
  error: string | null;
  onExtract: () => void;
  onToggle: (label: string) => void;
  onCompose: () => void;
  onResetExtraction: () => void;
}

/** Process 1 side panel: [model_1 extract] → [human select] → [tool_1 compose] */
export function InitializePanel(p: Props) {
  if (!p.candidateEntities) {
    return (
      <div className="panel">
        <h3>1 · Initialize knowledge graph</h3>
        <p className="hint">Paste a lecture transcript on the left (or load the sample), then let the extraction model find candidate concepts and relations.</p>
        <button className="primary" disabled={p.extracting || p.transcript.trim().length < 50} onClick={p.onExtract}>
          {p.extracting ? 'Extracting…' : 'Extract candidate entities'}
        </button>
        {p.extracting && <p className="hint">model_1 is reading the transcript. This can take up to a minute.</p>}
        {p.error && <p className="error">{p.error}</p>}
      </div>
    );
  }
  const ready = p.initialEntities.length === p.required;
  return (
    <div className="panel">
      <h3>1 · Initialize knowledge graph</h3>
      <p className="hint">
        model_1 found <b>{p.candidateEntities.length}</b> candidate concepts (dotted underline) and{' '}
        <b>{p.candidateRelations?.links.length ?? 0}</b> candidate relations. Highlight <b>{p.required}</b> key concepts in the
        transcript: click an underlined concept or select any phrase with the mouse.
      </p>
      <div className="counter">
        {p.initialEntities.length} / {p.required} highlighted
      </div>
      <ul className="chips">
        {p.initialEntities.map((l) => (
          <li key={l} className="chip chip-picked">
            {l}
            <button className="x" onClick={() => p.onToggle(l)} title="Remove">
              ×
            </button>
          </li>
        ))}
      </ul>
      <button className="primary" disabled={!ready} onClick={p.onCompose}>
        Create knowledge graph
      </button>
      <button className="link" onClick={p.onResetExtraction}>
        Edit transcript / re-extract
      </button>
    </div>
  );
}
