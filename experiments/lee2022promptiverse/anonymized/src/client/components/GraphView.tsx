import { useEffect, useRef } from "react";
import cytoscape, { type Core } from "cytoscape";
import type { ConceptGraph } from "../../shared/types";

interface Props {
  graph: ConceptGraph;
  /** node ids drawn as selected */
  selectedNodes?: string[];
  /** node ids drawn as candidates */
  candidateNodes?: string[];
  selectedEdge?: string | null;
  onNodeClick?: (id: string) => void;
  onEdgeClick?: (id: string) => void;
  onBackgroundClick?: () => void;
  accent?: string;
}

const STYLE = (accent: string): cytoscape.StylesheetJson => [
  {
    selector: "node",
    style: {
      label: "data(label)",
      "text-wrap": "wrap",
      "text-max-width": "110px",
      "text-valign": "center",
      "font-size": 12,
      "background-color": "#fff",
      "border-width": 1.5,
      "border-color": accent,
      shape: "round-rectangle",
      width: "label",
      height: "label",
      padding: "8px",
      color: "#1f2933",
    },
  },
  {
    selector: "edge",
    style: {
      label: "data(relation)",
      "font-size": 10,
      color: "#52606d",
      "text-background-color": "#f7f8fa",
      "text-background-opacity": 1,
      "text-background-padding": "2px",
      "curve-style": "bezier",
      "target-arrow-shape": "triangle",
      "line-color": "#9aa5b1",
      "target-arrow-color": "#9aa5b1",
      width: 1.5,
    },
  },
  { selector: "node.candidate", style: { "border-style": "dashed", "border-width": 2.5, "border-color": "#e8a33d", "background-color": "#fff8eb" } },
  { selector: "node.sel", style: { "background-color": accent, color: "#fff", "border-color": accent } },
  { selector: "edge.sel", style: { "line-color": accent, "target-arrow-color": accent, width: 3 } },
];

export function GraphView({
  graph,
  selectedNodes = [],
  candidateNodes = [],
  selectedEdge = null,
  onNodeClick,
  onEdgeClick,
  onBackgroundClick,
  accent = "#3e63dd",
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  const handlers = useRef({ onNodeClick, onEdgeClick, onBackgroundClick });
  handlers.current = { onNodeClick, onEdgeClick, onBackgroundClick };

  useEffect(() => {
    const cy = cytoscape({ container: ref.current, style: STYLE(accent), wheelSensitivity: 0.3, minZoom: 0.2, maxZoom: 3 });
    cy.on("tap", "node", (e) => handlers.current.onNodeClick?.(e.target.id()));
    cy.on("tap", "edge", (e) => handlers.current.onEdgeClick?.(e.target.id()));
    cy.on("tap", (e) => {
      if (e.target === cy) handlers.current.onBackgroundClick?.();
    });
    cyRef.current = cy;
    return () => cy.destroy();
  }, [accent]);

  // sync elements, keeping positions of existing nodes
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    const nodeIds = new Set(graph.nodes.map((n) => n.id));
    const edgeIds = new Set(graph.edges.map((e) => e.id));
    let structural = false;
    cy.batch(() => {
      cy.elements().forEach((el) => {
        if (!(el.isNode() ? nodeIds : edgeIds).has(el.id())) (el.remove(), (structural = true));
      });
      const center = { x: cy.width() / 2, y: cy.height() / 2 };
      for (const n of graph.nodes) {
        const el = cy.getElementById(n.id);
        if (el.nonempty()) el.data("label", n.label);
        else {
          cy.add({ group: "nodes", data: { id: n.id, label: n.label }, position: { x: center.x + Math.random() * 40, y: center.y + Math.random() * 40 } });
          structural = true;
        }
      }
      for (const e of graph.edges) {
        const el: cytoscape.CollectionReturnValue = cy.getElementById(e.id);
        if (el.nonempty()) {
          el.data("relation", e.relation);
          if (el.data("source") !== e.source) (el.remove(), (structural = true));
          else continue;
        }
        cy.add({ group: "edges", data: { id: e.id, source: e.source, target: e.target, relation: e.relation } });
        structural = true;
      }
    });
    if (structural && graph.nodes.length) {
      cy.layout({ name: "cose", animate: false, randomize: false, nodeRepulsion: () => 9000, idealEdgeLength: () => 110, padding: 30 } as any).run();
      cy.fit(undefined, 30);
    }
  }, [graph]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements().removeClass("sel candidate");
    for (const id of candidateNodes) cy.getElementById(id).addClass("candidate");
    for (const id of selectedNodes) cy.getElementById(id).addClass("sel");
    if (selectedEdge) cy.getElementById(selectedEdge).addClass("sel");
  }, [graph, selectedNodes.join("|"), candidateNodes.join("|"), selectedEdge]);

  return <div ref={ref} className="graph" />;
}
