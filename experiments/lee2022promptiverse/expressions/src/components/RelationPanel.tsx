import { useEffect, useMemo, useState } from 'react';
import {
  RELATION_CLASSES,
  type CandidateGraph,
  type EntityPair,
  type KnowledgeGraph,
  type RecommendedClass,
  type RelationClass,
} from '../types.ts';
import { matchRelatedEntities } from '../tools/tool1.ts';
import { generatePrompt } from '../tools/tool2.ts';
import { recommendClasses } from '../api.ts';

interface Props {
  transcript: string;
  candidateRelations: CandidateGraph;
  kg: KnowledgeGraph;
  sourceEntity: string | null; // source_entity_1, selected by clicking the graph
  entityPair: EntityPair | null; // entity_pair_1
  onPickTarget: (target: string) => void;
  onClear: () => void;
  onCommit: (pair: EntityPair, relationClass: RelationClass, prompt: string) => void;
}

/**
 * Process 3: [human select] source → [tool_1 match] related_entities → [human select] entity_pair
 * → [model_2 assign] recommended_classes → [human assign] relation_class → [tool_2 generate] prompt_preview
 * → [tool_1 modify]; loops back to the graph.
 */
export function RelationPanel({ transcript, candidateRelations, kg, sourceEntity, entityPair, onPickTarget, onClear, onCommit }: Props) {
  const name = (id: string) => kg.nodes.find((n) => n.id === id)?.name ?? id;

  // related_entities_1*
  const related = useMemo(
    () => (sourceEntity ? matchRelatedEntities(sourceEntity, kg, candidateRelations, transcript) : []),
    [sourceEntity, kg, candidateRelations, transcript],
  );

  const [recommended, setRecommended] = useState<RecommendedClass[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [relationClass, setRelationClass] = useState<RelationClass | null>(null);
  const [attempt, setAttempt] = useState(0);

  // [model_2 assign] runs as soon as the pair is chosen.
  useEffect(() => {
    setRecommended(null);
    setRelationClass(null);
    setError(null);
    if (!entityPair) return;
    const s = kg.nodes.find((n) => n.id === entityPair.source);
    const t = kg.nodes.find((n) => n.id === entityPair.target);
    if (!s || !t) return;
    const sk = s.candidateId ?? s.id;
    const tk = t.candidateId ?? t.id;
    let cancelled = false;
    setLoading(true);
    recommendClasses({
      transcript,
      source: { name: s.name, description: s.description },
      target: { name: t.name, description: t.description },
      candidateEvidence: candidateRelations.edges.filter(
        (e) => (e.source === sk && e.target === tk) || (e.source === tk && e.target === sk),
      ),
      existingRelations: kg.edges
        .filter((e) => [s.id, t.id].includes(e.source) || [s.id, t.id].includes(e.target))
        .map((e) => `${name(e.source)} ${e.relationClass} ${name(e.target)}`),
    })
      .then((r) => !cancelled && setRecommended(r))
      .catch((e) => !cancelled && setError((e as Error).message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityPair?.source, entityPair?.target, attempt]);

  // prompt_preview_1 — [tool_2 generate]
  const preview = entityPair && relationClass ? generatePrompt(name(entityPair.source), name(entityPair.target), relationClass) : '';

  if (kg.nodes.length < 2) return <div className="panel"><h2>3 · Add relations</h2><p className="muted">Add at least two entities first.</p></div>;

  return (
    <div className="panel">
      <h2>3 · Add relations</h2>
      {!sourceEntity && <p className="hint">Click an entity in the graph to start a relation from it.</p>}

      {sourceEntity && (
        <>
          <div className="pill-row">
            Source: <span className="pill primary">{name(sourceEntity)}</span>
            <button className="link" onClick={onClear}>clear</button>
          </div>
          {!entityPair && (
            <>
              <h3>Related entities</h3>
              <p className="hint">Ranked by extracted relations and co-occurrence in the transcript. Pick the target.</p>
              {related.length === 0 && <div className="muted">No unlinked entities left.</div>}
              <ul className="suggestions">
                {related.map((r) => (
                  <li key={r.nodeId} onClick={() => onPickTarget(r.nodeId)} className={r.score > 0 ? '' : 'weak'}>
                    <span className="plus">→</span>
                    <div>
                      <strong>{r.name}</strong>
                      <div className="muted small">{r.evidence.join(' · ') || 'no evidence in transcript'}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {entityPair && (
        <>
          <div className="pair">
            <span className="pill primary">{name(entityPair.source)}</span>
            <span className="muted">→ ? →</span>
            <span className="pill secondary">{name(entityPair.target)}</span>
          </div>
          <h3>Relation class</h3>
          {loading && <div className="loading">model_2 is recommending relation classes…</div>}
          {error && (
            <div className="error">
              {error} <button className="link" onClick={() => setAttempt((a) => a + 1)}>retry</button>
            </div>
          )}
          {recommended && (
            <ul className="recs">
              {recommended.map((r) => (
                <li key={r.relationClass} className={relationClass === r.relationClass ? 'on' : ''} onClick={() => setRelationClass(r.relationClass)}>
                  <div className="rec-head">
                    <strong>{r.relationClass}</strong>
                    <span className="bar"><span style={{ width: `${Math.round(r.confidence * 100)}%` }} /></span>
                    <span className="muted small">{Math.round(r.confidence * 100)}%</span>
                  </div>
                  <div className="muted small">{r.rationale}</div>
                </li>
              ))}
            </ul>
          )}
          {(recommended || error) && (
            <>
              <div className="muted small">or choose any class:</div>
              <div className="class-grid">
                {RELATION_CLASSES.map((c) => (
                  <button key={c} className={relationClass === c ? 'on' : recommended?.some((r) => r.relationClass === c) ? 'rec' : ''} onClick={() => setRelationClass(c)}>
                    {c}
                  </button>
                ))}
              </div>
            </>
          )}
          {relationClass && (
            <>
              <h3>Prompt preview</h3>
              <blockquote className="preview">{preview}</blockquote>
              <div className="row">
                <button className="primary" onClick={() => onCommit(entityPair, relationClass, preview)}>Add relation</button>
                <button onClick={onClear}>Cancel</button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
