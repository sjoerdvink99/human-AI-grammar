/** P1 [human modify] r3_1 → r3_2: click two nodes to add/remove an edge; click an edge to reverse or delete it. */
import { useState } from 'react';
import { Graph, reverseEdge, toggleEdge } from '../lib/graph';
import { GraphView } from './GraphView';

interface Props {
  graph: Graph;
  weights?: number[][] | null;
  onChange: (g: Graph) => void;
  onError: (m: string) => void;
}

export function GraphEditor({ graph, weights, onChange, onError }: Props) {
  const [from, setFrom] = useState<number | null>(null);
  const [edge, setEdge] = useState<[number, number] | null>(null);
  const nodeClick = (i: number) => {
    setEdge(null);
    if (from === null) return setFrom(i);
    if (from === i) return setFrom(null);
    const g = toggleEdge(graph, from, i);
    if (!g) onError(`Adding ${graph.nodes[from]} → ${graph.nodes[i]} would create a cycle.`);
    else onChange(g);
    setFrom(null);
  };
  const live = edge && graph.adj[edge[0]][edge[1]] ? edge : null;
  return (
    <div className="graph-editor">
      <GraphView graph={graph} weights={weights} selectedNode={from} onNodeClick={nodeClick} onEdgeClick={(i, j) => { setFrom(null); setEdge([i, j]); }} />
      <div className="editor-bar">
        {live ? (
          <>
            <span>
              Edge <b>{graph.nodes[live[0]]} → {graph.nodes[live[1]]}</b>
            </span>
            <button
              onClick={() => {
                const g = reverseEdge(graph, live[0], live[1]);
                if (!g) onError('Reversing would create a cycle.');
                else onChange(g);
                setEdge(null);
              }}
            >
              Reverse
            </button>
            <button onClick={() => { onChange(toggleEdge(graph, live[0], live[1])!); setEdge(null); }}>Delete</button>
          </>
        ) : from !== null ? (
          <span>
            From <b>{graph.nodes[from]}</b> — click a target node (click again to cancel)
          </span>
        ) : (
          <span className="muted">Click a node, then another node to add or remove an edge. Click an edge to reverse or delete it.</span>
        )}
      </div>
    </div>
  );
}
