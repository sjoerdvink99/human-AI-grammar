import { useState } from 'react';
import { cardIdsIn, nodeKey, useStore } from '../state/store';
import type { DocCard, HierarchyGroup, HierarchyNode } from '../types';
import { SAMPLE_CHARTS } from '../data/samples';

/**
 * documentation_hierarchy_n (graph) shown as an outline.
 * Process 4 creates groups (in CardList). Process 5 — [human modify]: rename, drag to reorder/nest,
 * ungroup, remove from group.
 */
export function HierarchyView() {
  const { state } = useStore();
  const [copied, setCopied] = useState(false);
  const root = state.hierarchy;
  const byId = new Map(state.cards.map((c) => [c.id, c]));

  function toMarkdown(g: HierarchyGroup, depth: number): string {
    const lines: string[] = [];
    if (depth > 0) lines.push(`${'#'.repeat(Math.min(depth + 1, 6))} ${g.title}\n`);
    for (const c of g.children) {
      if (c.kind === 'group') lines.push(toMarkdown(c, depth + 1));
      else {
        const card = byId.get(c.cardId);
        if (!card) continue;
        lines.push(`**${card.title}** — ${card.text}`);
        for (const cmp of card.comparisons) lines.push(`- ${cmp.text}`);
        lines.push('');
      }
    }
    return lines.join('\n');
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Documentation structure</h2>
        {root.children.length > 0 && (
          <button
            className="ghost small"
            onClick={async () => {
              await navigator.clipboard.writeText(toMarkdown(root, 0));
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? 'Copied ✓' : 'Copy as Markdown'}
          </button>
        )}
      </div>
      {root.children.length === 0 ? (
        <p className="muted">Tick cards and press “Group” to build a hierarchy. Drag cards or groups to rearrange.</p>
      ) : (
        <GroupNode group={root} depth={0} byId={byId} />
      )}
      <UngroupedHint inTree={new Set(cardIdsIn(root))} />
    </section>
  );
}

function UngroupedHint({ inTree }: { inTree: Set<string> }) {
  const { state } = useStore();
  const n = state.cards.filter((c) => !inTree.has(c.id)).length;
  if (!n || inTree.size === 0) return null;
  return <p className="muted small">{n} card{n === 1 ? '' : 's'} not in the structure yet — drag from the list.</p>;
}

function GroupNode({ group, depth, byId }: { group: HierarchyGroup; depth: number; byId: Map<string, DocCard> }) {
  const { dispatch } = useStore();
  const [over, setOver] = useState(false);
  const isRoot = depth === 0;

  const drop = (index?: number) => (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    const key = e.dataTransfer.getData('text/node');
    if (key) dispatch({ type: 'moveNode', nodeKey: key, targetGroupId: group.id, index });
  };

  return (
    <div
      className={`h-group ${over ? 'over' : ''} ${isRoot ? 'root' : ''}`}
      draggable={!isRoot}
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.setData('text/node', `g:${group.id}`);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop()}
    >
      {!isRoot && (
        <div className="h-head">
          <span className="grip" title="Drag to move">⠿</span>
          <input
            className="h-title"
            value={group.title}
            onChange={(e) => dispatch({ type: 'renameGroup', id: group.id, title: e.target.value })}
            aria-label="Group title"
          />
          <button className="ghost small" onClick={() => dispatch({ type: 'ungroup', id: group.id })} title="Dissolve group, keep its items">
            ungroup
          </button>
        </div>
      )}
      <ul className="h-children">
        {group.children.map((c, i) => (
          <li key={nodeKey(c)} onDrop={drop(i)} onDragOver={(e) => e.preventDefault()}>
            {c.kind === 'group' ? <GroupNode group={c} depth={depth + 1} byId={byId} /> : <Leaf node={c} card={byId.get(c.cardId)} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Leaf({ node, card }: { node: HierarchyNode & { kind: 'card' }; card?: DocCard }) {
  const { state, dispatch } = useStore();
  if (!card) return null;
  const chart = SAMPLE_CHARTS.find((s) => s.id === card.chartId);
  return (
    <div
      className={`h-leaf ${state.selectedCardId === card.id ? 'selected' : ''}`}
      draggable
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.setData('text/node', nodeKey(node));
      }}
    >
      <span className="grip">⠿</span>
      <button
        className="link"
        onClick={() => {
          if (card.chartId !== state.chartId) dispatch({ type: 'setChart', chartId: card.chartId });
          dispatch({ type: 'selectCard', id: card.id });
        }}
        title={card.text}
      >
        {card.title}
      </button>
      {chart && chart.id !== state.chartId && <span className="muted small">({chart.title})</span>}
      <button className="ghost small" onClick={() => dispatch({ type: 'removeFromHierarchy', nodeKey: nodeKey(node) })} title="Remove from structure (card is kept)">
        ✕
      </button>
    </div>
  );
}
