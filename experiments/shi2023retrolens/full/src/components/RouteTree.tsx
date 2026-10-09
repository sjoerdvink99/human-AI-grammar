/**
 * `(route_*: artifact graph)` as a node-link view: the retrosynthetic tree, target at the top,
 * reactants below their product. Clicking a molecule selects it, which is what processes 2, 3 and
 * 5 act on.
 */
import { useMemo } from 'react';
import type { Assessment, ProblematicMolecule, RouteNode } from '../../shared/types';
import { AVAILABILITY_LABELS } from '../../shared/types';
import { Molecule } from './Molecule';

const NODE_W = 176;
const NODE_H = 150;
const GAP_X = 20;
const GAP_Y = 76;

interface Placed {
  node: RouteNode;
  x: number;
  y: number;
  depth: number;
  parent?: Placed;
}

/** Simple tidy layout: leaves are packed left to right, parents centre over their children. */
function layout(root: RouteNode): Placed[] {
  const placed: Placed[] = [];
  let cursor = 0;

  const place = (node: RouteNode, depth: number, parent?: Placed): Placed => {
    if (node.children.length === 0) {
      const entry: Placed = { node, x: cursor, y: depth * (NODE_H + GAP_Y), depth, parent };
      cursor += NODE_W + GAP_X;
      placed.push(entry);
      return entry;
    }
    const entry: Placed = { node, x: 0, y: depth * (NODE_H + GAP_Y), depth, parent };
    placed.push(entry);
    const children = node.children.map((c) => place(c, depth + 1, entry));
    entry.x = (children[0].x + children[children.length - 1].x) / 2;
    return entry;
  };

  place(root, 0);
  return placed;
}

function statusClass(assessment: Assessment | undefined, node: RouteNode): string {
  if (node.children.length > 0) return 'node-internal';
  if (!assessment) return 'node-unknown';
  switch (assessment.ai_eligibility_1) {
    case 'no_deconstruction_needed':
      return 'node-available';
    case 'eligible':
      return 'node-ai-eligible';
    case 'too_complex':
      return 'node-too-complex';
    default:
      return 'node-unknown';
  }
}

export function RouteTree({
  root,
  nodeAssessments,
  selectedNodeId,
  problems,
  onSelect,
}: {
  root: RouteNode;
  nodeAssessments: Record<string, Assessment>;
  selectedNodeId?: string;
  problems: ProblematicMolecule[];
  onSelect: (nodeId: string) => void;
}) {
  const placed = useMemo(() => layout(root), [root]);
  const width = Math.max(...placed.map((p) => p.x)) + NODE_W + 40;
  const height = Math.max(...placed.map((p) => p.y)) + NODE_H + 40;
  const problemByNode = new Map(problems.map((p) => [p.nodeId, p]));

  return (
    <div className="route-tree" style={{ width, height }}>
      <svg className="route-edges" width={width} height={height}>
        {placed
          .filter((p) => p.parent)
          .map((p) => {
            const from = p.parent!;
            const x1 = from.x + NODE_W / 2;
            const y1 = from.y + NODE_H;
            const x2 = p.x + NODE_W / 2;
            const y2 = p.y;
            const mid = (y1 + y2) / 2;
            return (
              <path
                key={`${from.node.id}-${p.node.id}`}
                d={`M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}`}
                className={from.node.origin === 'ai' || p.node.origin === 'ai' ? 'edge edge-ai' : 'edge'}
              />
            );
          })}
      </svg>

      {placed
        .filter((p) => p.node.children.length > 0)
        .map((p) => (
          <div
            key={`label-${p.node.id}`}
            className="reaction-label"
            style={{ left: p.x + NODE_W / 2 - 80, top: p.y + NODE_H + GAP_Y / 2 - 22 }}
          >
            <span className={`reaction-chip ${p.node.children[0]?.origin === 'ai' ? 'chip-ai' : 'chip-manual'}`}>
              {p.node.children[0]?.origin === 'ai' ? 'AI' : 'manual'}
            </span>
            <span className="reaction-name">{p.node.reactionName ?? 'unspecified step'}</span>
            {p.node.conditions && <span className="reaction-conditions">{p.node.conditions}</span>}
          </div>
        ))}

      {placed.map((p) => {
        const assessment = nodeAssessments[p.node.id];
        const problem = problemByNode.get(p.node.id);
        return (
          <button
            type="button"
            key={p.node.id}
            className={[
              'route-node',
              statusClass(assessment, p.node),
              selectedNodeId === p.node.id ? 'selected' : '',
              problem ? 'problematic' : '',
            ].join(' ')}
            style={{ left: p.x, top: p.y, width: NODE_W, height: NODE_H }}
            onClick={() => onSelect(p.node.id)}
            title={
              assessment
                ? `${AVAILABILITY_LABELS[assessment.availability_1]} · largest ring ${assessment.largest_ring_1.size}`
                : p.node.smiles
            }
          >
            <Molecule smiles={p.node.smiles} width={NODE_W - 12} height={82} />
            <div className="node-smiles">{p.node.smiles}</div>
            <div className="node-badges">
              {p.node.origin === 'target' && <span className="badge badge-target">target</span>}
              {assessment?.availability_1 === 'purchasable' && (
                <span className="badge badge-available">purchasable</span>
              )}
              {assessment?.availability_1 === 'readily_available' && (
                <span className="badge badge-available">on bench</span>
              )}
              {assessment?.ai_eligibility_1 === 'too_complex' && (
                <span className="badge badge-complex">ring {assessment.largest_ring_1.size}</span>
              )}
              {problem && <span className="badge badge-problem">{problem.problem.replace('_', ' ')}</span>}
            </div>
          </button>
        );
      })}
    </div>
  );
}
