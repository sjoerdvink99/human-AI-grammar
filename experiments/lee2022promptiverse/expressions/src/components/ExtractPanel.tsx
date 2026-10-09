import { useState } from 'react';
import type { CandidateEntity, CandidateGraph } from '../types.ts';

interface Props {
  transcript: string;
  candidates: CandidateEntity[];
  candidateRelations: CandidateGraph;
  hasGraph: boolean;
  extracting: boolean;
  error: string | null;
  onExtract: () => void;
  onCompose: (initialEntityIds: string[]) => void;
}

/** Process 1: [model_1 extract] → [human select] initial_entities → [tool_1 compose]. */
export function ExtractPanel({ transcript, candidates, candidateRelations, hasGraph, extracting, error, onExtract, onCompose }: Props) {
  // initial_entities_1*
  const [initialEntities, setInitialEntities] = useState<string[]>([]);
  const toggle = (id: string) =>
    setInitialEntities((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const degree = (id: string) => candidateRelations.edges.filter((e) => e.source === id || e.target === id).length;

  return (
    <div className="panel">
      <h2>1 · Extract candidates</h2>
      <p className="hint">The model reads the transcript and proposes concepts and the relations between them.</p>
      <button className="primary" disabled={extracting || transcript.trim().length < 20} onClick={onExtract}>
        {extracting ? 'Extracting…' : candidates.length ? 'Re-extract from transcript' : 'Extract from transcript'}
      </button>
      {extracting && <div className="loading">model_1 is reading the transcript — this can take up to a minute.</div>}
      {error && <div className="error">{error}</div>}

      {candidates.length > 0 && (
        <>
          <h3>
            Candidate entities <span className="count">{candidates.length}</span>
            <span className="count">{candidateRelations.edges.length} candidate relations</span>
          </h3>
          <p className="hint">Select the entities to start the knowledge graph with.</p>
          <div className="row">
            <button onClick={() => setInitialEntities(candidates.map((c) => c.id))}>All</button>
            <button onClick={() => setInitialEntities(candidates.slice(0, 8).map((c) => c.id))}>Top 8</button>
            <button onClick={() => setInitialEntities([])}>None</button>
          </div>
          <ul className="checklist">
            {candidates.map((c) => (
              <li key={c.id} className={initialEntities.includes(c.id) ? 'on' : ''} onClick={() => toggle(c.id)}>
                <input type="checkbox" readOnly checked={initialEntities.includes(c.id)} />
                <div>
                  <strong>{c.name}</strong> <span className="muted">· {degree(c.id)} links</span>
                  <div className="muted small">{c.description}</div>
                </div>
              </li>
            ))}
          </ul>
          <button
            className="primary"
            disabled={initialEntities.length === 0}
            onClick={() => {
              if (hasGraph && !confirm('Replace the current knowledge graph with a new one?')) return;
              onCompose(initialEntities);
            }}
          >
            Build knowledge graph ({initialEntities.length})
          </button>
        </>
      )}
    </div>
  );
}
