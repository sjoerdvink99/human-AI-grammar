// r4 (artifact graph) node-link view; human select (r10/r14/r21/r24) happens directly on it.
import cytoscape, { type Core, type ElementDefinition } from "cytoscape";
import cySvg from "cytoscape-svg";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { ExportFormat, IdeaGraph } from "../shared/types";
import { ROOT_ID } from "../shared/tools";

cytoscape.use(cySvg);

export const KIND_COLORS: Record<string, string> = {
  root: "#1f2937",
  idea: "#2563eb",
  question: "#9333ea",
  example: "#059669",
  counterpoint: "#dc2626",
  note: "#ca8a04",
};

const STYLE: cytoscape.StylesheetJson = [
  {
    selector: "node",
    style: {
      label: "data(label)",
      "text-wrap": "wrap",
      "text-max-width": "140px",
      "text-valign": "center",
      "text-halign": "center",
      "font-size": 11,
      "font-family": "Inter, system-ui, sans-serif",
      color: "#111827",
      "background-color": "#ffffff",
      "border-width": 2,
      "border-color": "data(color)",
      shape: "round-rectangle",
      width: "label",
      height: "label",
      padding: "10px",
    },
  },
  { selector: "node[kind = 'root']", style: { "background-color": "#1f2937", color: "#fff", "font-size": 14, "font-weight": "bold" } },
  { selector: "node[origin = 'human']", style: { "border-style": "dashed" } },
  { selector: "node:selected", style: { "background-color": "#fef3c7", "border-width": 4, "border-color": "#f59e0b" } },
  { selector: "node[kind = 'root']:selected", style: { "background-color": "#92400e" } },
  {
    selector: "edge",
    style: {
      width: 1.5,
      "line-color": "#9ca3af",
      "target-arrow-color": "#9ca3af",
      "target-arrow-shape": "triangle",
      "curve-style": "bezier",
      label: "data(label)",
      "font-size": 9,
      color: "#6b7280",
      "text-background-color": "#fff",
      "text-background-opacity": 1,
      "text-background-padding": "2px",
    },
  },
  { selector: "edge[?cross]", style: { "line-style": "dashed", "line-color": "#f97316", "target-arrow-color": "#f97316", color: "#c2410c" } },
  { selector: "edge:selected", style: { "line-color": "#f59e0b", width: 3 } },
];

function toElements(g: IdeaGraph): ElementDefinition[] {
  return [
    ...g.nodes.map((n) => ({
      data: {
        id: n.id,
        label: n.score !== undefined ? `${n.title}\n(relevance ${Math.round(n.score * 100)}%)` : n.title,
        kind: n.kind,
        origin: n.origin,
        color: KIND_COLORS[n.kind] ?? "#6b7280",
      },
    })),
    ...g.edges.map((e) => ({
      data: {
        id: e.id,
        source: e.source,
        target: e.target,
        cross: !!e.crossLink,
        label: e.relation === "branch" ? "" : e.weight !== undefined ? `${e.relation} · ${e.weight.toFixed(2)}` : e.relation,
      },
    })),
  ];
}

const layoutOpts = (g: IdeaGraph): cytoscape.LayoutOptions => ({
  name: "breadthfirst",
  directed: true,
  roots: g.nodes.some((n) => n.id === ROOT_ID) ? [ROOT_ID] : undefined,
  spacingFactor: 1.1,
  padding: 30,
  animate: false,
});

/** [tool_1 translate]: a graph → image data URL. Used for r20 (whole map) and r23 (subgraph). */
export function renderGraphImage(g: IdeaGraph, format: ExportFormat): string {
  const div = document.createElement("div");
  div.style.cssText = "position:fixed;left:-10000px;top:0;width:1600px;height:1200px;";
  document.body.appendChild(div);
  const cy = cytoscape({ container: div, elements: toElements(g), style: STYLE });
  // A subgraph may not contain the root; breadthfirst then picks roots itself.
  cy.layout(layoutOpts(g)).run();
  let out: string;
  if (format === "svg") {
    const svg: string = (cy as unknown as { svg: (o: object) => string }).svg({ full: true, scale: 1, bg: "#ffffff" });
    out = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  } else if (format === "jpg") {
    out = cy.jpg({ full: true, scale: 2, bg: "#ffffff", quality: 0.92 });
  } else {
    out = cy.png({ full: true, scale: 2, bg: "#ffffff" });
  }
  cy.destroy();
  div.remove();
  return out;
}

export interface GraphViewHandle {
  fit(): void;
}

interface Props {
  graph: IdeaGraph;
  selection: string[];
  onSelectionChange(ids: string[]): void;
}

export const GraphView = forwardRef<GraphViewHandle, Props>(function GraphView({ graph, selection, onSelectionChange }, ref) {
  const container = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  const onSel = useRef(onSelectionChange);
  onSel.current = onSelectionChange;
  const syncing = useRef(false);

  useImperativeHandle(ref, () => ({ fit: () => cyRef.current?.fit(undefined, 30) }));

  useEffect(() => {
    const cy = cytoscape({
      container: container.current,
      style: STYLE,
      boxSelectionEnabled: true,
      // "single": a plain click replaces the selection; shift/ctrl/cmd-click and shift-drag add to it.
      selectionType: "single",
      wheelSensitivity: 0.3,
    });
    const emit = () => {
      if (syncing.current) return;
      onSel.current(cy.nodes(":selected").map((n) => n.id()));
    };
    cy.on("select unselect", "node", emit);
    cyRef.current = cy;
    (window as unknown as { __ideaMapCy?: Core }).__ideaMapCy = cy; // test/debug hook
    return () => cy.destroy();
  }, []);

  // Graph changes → re-render, keeping positions of existing nodes stable when the structure only grows.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    syncing.current = true;
    cy.batch(() => {
      cy.elements().remove();
      cy.add(toElements(graph));
      cy.edges().unselectify();
    });
    cy.layout(layoutOpts(graph)).run();
    cy.fit(undefined, 30);
    cy.nodes().forEach((n) => {
      if (selection.includes(n.id())) n.select();
    });
    syncing.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph]);

  // App-driven selection → view.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    syncing.current = true;
    cy.batch(() => {
      cy.nodes().forEach((n) => {
        const want = selection.includes(n.id());
        if (want && !n.selected()) n.select();
        if (!want && n.selected()) n.unselect();
      });
    });
    syncing.current = false;
  }, [selection]);

  return <div ref={container} className="graph-canvas" />;
});
