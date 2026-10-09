import { clusterColor } from '../lib/colors';
import type { ClusterTree, Doc, Suggestion } from '../lib/types';

interface Props {
  tree: ClusterTree;
  suggestions: Suggestion[]; // r20
  current: Suggestion | null; // r21 (shown on the map as r22)
  docById: Map<string, Doc>;
  onAccept: (s: Suggestion) => void; // r23 = accept → [tool_4 modify]
  onReject: (s: Suggestion) => void; // r23 = reject
}

/** P4: the tool's strongest suggestion, highlighted on the map, with accept / reject. */
export function SuggestionPanel({ tree, suggestions, current, docById, onAccept, onReject }: Props) {
  const name = (id: number) => tree.clusters.find((c) => c.id === id)?.name ?? `cluster ${id}`;
  return (
    <div className="panel suggestion">
      <div className="panel-head">
        <h2>Suggested reassignment <small>{suggestions.length} pending</small></h2>
      </div>
      {!current ? (
        <p className="muted small">The clusters and the explanation tree agree — no suggestions. Retrain after editing to get new ones.</p>
      ) : (
        <div className="sugg">
          <p>“{docById.get(current.docId)?.text}”</p>
          <p className="small">
            <Tag id={current.from} name={name(current.from)} /> → <Tag id={current.to} name={name(current.to)} />{' '}
            <span className="muted">confidence {(current.confidence * 100).toFixed(0)}%</span>
          </p>
          <p className="rule small">because {current.rule}</p>
          <div className="row">
            <button onClick={() => onAccept(current)}>Accept</button>
            <button className="ghost" onClick={() => onReject(current)}>Reject</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Tag({ id, name }: { id: number; name: string }) {
  return (
    <span className="tag">
      <span className="swatch" style={{ background: clusterColor(id) }} />
      {name}
    </span>
  );
}
