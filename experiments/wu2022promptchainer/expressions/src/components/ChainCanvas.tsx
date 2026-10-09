// P1 [human compose]: the chain (artifact graph) as a node-link view the user wires by hand.
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import { useCallback, useMemo } from "react";
import type { ChainEdge, ChainNode, NodeKind } from "../engine/types";
import { setState, useStore } from "../state/store";
import { ChainNodeView, KIND_META } from "./ChainNodeView";

const nodeTypes = Object.fromEntries(Object.keys(KIND_META).map((k) => [k, ChainNodeView]));

export function ChainCanvas() {
  const chain = useStore((s) => s.chain);
  const selectedNodeId = useStore((s) => s.selectedNodeId);
  const nodes = useMemo(
    () => chain.nodes.map((n) => ({ ...n, selected: n.id === selectedNodeId }) as Node),
    [chain.nodes, selectedNodeId],
  );
  const edges = chain.edges as Edge[];

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    const removed = changes.filter((c) => c.type === "remove").map((c) => c.id);
    setState((s) => ({
      chain: {
        ...s.chain,
        nodes: applyNodeChanges(changes.filter((c) => c.type !== "select"), s.chain.nodes as Node[]) as unknown as ChainNode[],
        edges: s.chain.edges.filter((e) => !removed.includes(e.source) && !removed.includes(e.target)),
      },
      selectedNodeId: removed.includes(s.selectedNodeId ?? "") ? null : s.selectedNodeId,
    }));
  }, []);

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setState((s) => ({
      chain: { ...s.chain, edges: applyEdgeChanges(changes, s.chain.edges as Edge[]) as unknown as ChainEdge[] },
    }));
  }, []);

  const onConnect = useCallback((c: Connection) => {
    if (!c.source || !c.target || !c.sourceHandle || !c.targetHandle || c.source === c.target) return;
    const edge: ChainEdge = {
      id: `${c.source}.${c.sourceHandle}->${c.target}.${c.targetHandle}`,
      source: c.source,
      sourceHandle: c.sourceHandle,
      target: c.target,
      targetHandle: c.targetHandle,
    };
    // one incoming edge per input handle
    setState((s) => ({
      chain: {
        ...s.chain,
        edges: [...s.chain.edges.filter((e) => !(e.target === c.target && e.targetHandle === c.targetHandle)), edge],
      },
    }));
  }, []);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      onNodeClick={(_, n) => setState({ selectedNodeId: n.id, tab: "node" })}
      onPaneClick={() => setState({ selectedNodeId: null })}
      fitView
      deleteKeyCode={["Delete", "Backspace"]}
      defaultEdgeOptions={{ style: { strokeWidth: 2 } }}
    >
      <Background gap={20} />
      <Controls />
      <MiniMap pannable zoomable nodeColor={(n) => KIND_META[n.type as NodeKind]?.color ?? "#999"} />
    </ReactFlow>
  );
}
