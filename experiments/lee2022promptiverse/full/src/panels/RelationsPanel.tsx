import { RELATION_CLASSES, RELATION_COLORS, RELATION_INFO, type RelationClass } from '../../shared/relations';
import type { KGNode, RecommendedClass, RelatedEntity, SinglePrompt } from '../../shared/types';

interface Props {
  nodes: KGNode[];
  source: KGNode | null;
  target: KGNode | null;
  related: RelatedEntity[];
  recommended: RecommendedClass[] | null;
  classifying: boolean;
  classifyError: string | null;
  relationClass: RelationClass | null;
  preview: SinglePrompt | null;
  onPickTarget: (id: string) => void;
  onSwap: () => void;
  onRetryClassify: () => void;
  onPickClass: (c: RelationClass) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Process 3 side panel. */
export function RelationsPanel(p: Props) {
  const label = (id: string) => p.nodes.find((n) => n.id === id)?.label ?? id;
  const others = RELATION_CLASSES.filter((c) => !p.recommended?.some((r) => r.relation === c));
  return (
    <div className="panel">
      <h3>3 · Annotate knowledge relations</h3>
      {!p.source && <p className="hint">Click a concept in the graph or transcript to start a relation from it.</p>}

      {p.source && !p.target && (
        <>
          <p>
            From <b className="tag tag-source">{p.source.label}</b> — choose the concept to connect to:
          </p>
          {p.related.length > 0 ? (
            <ul className="suggestions">
              {p.related.map((r) => (
                <li key={r.nodeId}>
                  <button className="suggestion" onClick={() => p.onPickTarget(r.nodeId)}>
                    <span className="plus">→</span>
                    <span className="s-label">{label(r.nodeId)}</span>
                    <span className="s-meta">{r.reason}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">No related concepts recommended.</p>
          )}
          <p className="hint">Or click any other concept in the graph.</p>
          <button className="link" onClick={p.onCancel}>
            Cancel
          </button>
        </>
      )}

      {p.source && p.target && (
        <>
          <div className="pair">
            <b className="tag tag-source">{p.source.label}</b>
            <span>→</span>
            <b className="tag tag-target">{p.target.label}</b>
            <button className="link" onClick={p.onSwap} title="Swap direction">
              ⇄ swap
            </button>
          </div>
          <h4>Recommended relation types</h4>
          {p.classifying && <p className="hint loading">model_2 is classifying the relation…</p>}
          {p.classifyError && (
            <p className="error">
              {p.classifyError}{' '}
              <button className="link" onClick={p.onRetryClassify}>
                retry
              </button>
            </p>
          )}
          {p.recommended && (
            <div className="classes">
              {p.recommended.map((r) => (
                <button
                  key={r.relation}
                  className={`class-btn ${p.relationClass === r.relation ? 'active' : ''}`}
                  style={{ borderColor: RELATION_COLORS[r.relation] }}
                  onClick={() => p.onPickClass(r.relation)}
                  title={RELATION_INFO[r.relation].description}
                >
                  <span>{RELATION_INFO[r.relation].label}</span>
                  <span className="bar">
                    <span style={{ width: `${Math.round(r.score * 100)}%`, background: RELATION_COLORS[r.relation] }} />
                  </span>
                </button>
              ))}
            </div>
          )}
          {(p.recommended || p.classifyError) && (
            <label className="other">
              Other:{' '}
              <select value={p.relationClass && others.includes(p.relationClass) ? p.relationClass : ''} onChange={(e) => e.target.value && p.onPickClass(e.target.value as RelationClass)}>
                <option value="">—</option>
                {others.map((c) => (
                  <option key={c} value={c}>
                    {RELATION_INFO[c].label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {p.relationClass && p.preview && (
            <div className="preview">
              <h4>Prompt preview</h4>
              <p className="statement">
                {p.source.label} <i>{RELATION_INFO[p.relationClass].phrase}</i> {p.target.label}
              </p>
              <p className="q">Q: {p.preview.question}</p>
              <p className="a">A: {p.preview.answer}</p>
            </div>
          )}
          <div className="row">
            <button className="primary" disabled={!p.relationClass} onClick={p.onConfirm}>
              Confirm relation
            </button>
            <button className="link" onClick={p.onCancel}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}
