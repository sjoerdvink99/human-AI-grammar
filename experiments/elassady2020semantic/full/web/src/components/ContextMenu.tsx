import { useState } from 'react';
import type { ConceptNode, EditRequest } from '../../../shared/types';

interface Props {
  x: number;
  y: number;
  words: string[]; // selected_words
  hierarchy: ConceptNode[];
  onAction: (e: EditRequest) => void; // edit_action
  onClose: () => void;
}

/** Ordered tree listing (depth-first) for target submenus. */
export function orderedConcepts(nodes: ConceptNode[]): { node: ConceptNode; depth: number }[] {
  const out: { node: ConceptNode; depth: number }[] = [];
  const visit = (parent: string | null, depth: number) => {
    for (const n of nodes.filter((x) => x.parentId === parent)) {
      out.push({ node: n, depth });
      visit(n.id, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}

export default function ContextMenu({ x, y, words, hierarchy, onAction, onClose }: Props) {
  const [sub, setSub] = useState<'reassign' | 'demote' | null>(null);
  const owner = new Map<string, ConceptNode>();
  for (const n of hierarchy) for (const w of n.words) owner.set(w, n);
  const owners = [...new Set(words.map((w) => owner.get(w)).filter(Boolean))] as ConceptNode[];
  const unassigned = words.filter((w) => !owner.has(w)).length;
  const single = owners.length === 1 ? owners[0] : null;
  const whole = single ? single.words.every((w) => words.includes(w)) : false;
  const act = (e: Omit<EditRequest, 'words'>) => {
    onAction({ ...e, words });
    onClose();
  };
  const targets = orderedConcepts(hierarchy);

  const label = words.length === 1 ? `“${words[0]}”` : `${words.length} words`;
  return (
    <div className="context-menu" style={{ left: x, top: y }} onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
      <div className="cm-title">
        {label}
        {single ? ` in ${single.name}` : owners.length > 1 ? ` in ${owners.length} concepts` : ' (unassigned)'}
      </div>
      <button onMouseEnter={() => setSub('reassign')} className="has-sub">
        Reassign to ▸
      </button>
      <button onClick={() => act({ action: 'split' })} title="Move the selected words into a new concept next to their current one">
        Split into new concept
      </button>
      <button
        onClick={() => act({ action: 'merge' })}
        disabled={owners.length < 2 && !(owners.length === 1 && unassigned > 0)}
        title="Merge all concepts touched by the selection (unassigned words join them)"
      >
        Merge concepts{owners.length > 1 ? ` (${owners.map((o) => o.name).join(' + ')})` : ''}
      </button>
      <button
        onClick={() => act({ action: 'promote' })}
        disabled={!owners.length || (whole && !!single && single.parentId === null)}
        title={whole ? 'Move this concept one level up' : 'Make the selected words a concept one level up'}
      >
        Promote {whole ? 'concept' : 'to concept'}
      </button>
      <button onMouseEnter={() => setSub('demote')} className="has-sub" disabled={!owners.length}>
        Demote under ▸
      </button>
      <button onClick={() => act({ action: 'remove' })} disabled={!owners.length}>
        Remove from concept
      </button>
      <button className="cm-cancel" onClick={onClose}>
        Cancel
      </button>
      {sub && (
        <div className="context-sub">
          <div className="cm-title">{sub === 'reassign' ? 'Move words to…' : 'Place under…'}</div>
          {sub === 'demote' && !whole && single && (
            <button onClick={() => act({ action: 'demote', targetId: null })}>
              <em>new sub-concept of {single.name}</em>
            </button>
          )}
          {targets.map(({ node, depth }) => (
            <button
              key={node.id}
              style={{ paddingLeft: 10 + depth * 14 }}
              disabled={sub === 'reassign' ? single?.id === node.id && whole : single?.id === node.id}
              onClick={() => act({ action: sub, targetId: node.id })}
            >
              <span className="dot" style={{ background: node.color }} />
              {node.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
