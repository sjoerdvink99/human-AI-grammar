import { useState } from "react";
import { FOLLOW_UP_KINDS, type FollowUpKind, type TextMode } from "../shared/defaults";
import type { ExtractedParagraph, Graph, Highlight, Paragraph, ParagraphEvaluation } from "../shared/types";
import { GraphView } from "./GraphView";
import { AnnotatedSource, ParagraphText } from "./ParagraphText";

export type GraphSelection = { kind: "node" | "edge"; id: string };

interface Props {
  index: number;
  count: number;
  paragraph: Paragraph;
  extracted: ExtractedParagraph;
  graph: Graph;
  evaluation?: ParagraphEvaluation;
  textMode: TextMode;
  highlight: Highlight | null;
  busy: boolean;
  onSelectNode: (id: string) => void; // process 8
  onSelectEdge: (id: string) => void; // process 13
  onSelectSpan: (start: number, end: number) => void; // process 9
  onClearHighlight: () => void;
  onFollowUp: (sel: GraphSelection, kind: FollowUpKind) => void; // process 5
  onExpand: () => void; // process 6
  onDelete: () => void; // process 14
  onMove: (to: number) => void; // process 15
}

export function ParagraphCard(props: Props) {
  const { index, count, extracted, graph, evaluation, textMode, highlight, busy } = props;
  const [menu, setMenu] = useState<GraphSelection | null>(null);
  const hl = highlight && highlight.paragraph === index ? highlight : null;
  const label = menu
    ? menu.kind === "node"
      ? graph.nodes.find((n) => n.id === menu.id)?.label
      : graph.edges.find((e) => e.id === menu.id)?.label
    : "";

  return (
    <article className="card" onClick={() => { setMenu(null); props.onClearHighlight(); }}>
      <header className="card-head">
        <span className="pnum">¶ {index + 1}</span>
        {evaluation && !evaluation.valid && <span className="badge bad" title={evaluation.errors.join("\n")}>annotation errors</span>}
        {evaluation && evaluation.valid && evaluation.warnings.length > 0 && <span className="badge warn" title={evaluation.warnings.join("\n")}>{evaluation.warnings.length} warning</span>}
        <span className="spacer" />
        <button disabled={busy} onClick={(e) => { e.stopPropagation(); props.onExpand(); }} title="Ask the model to expand this paragraph">Expand</button>
        <select value="" disabled={busy || count < 2} onClick={(e) => e.stopPropagation()}
          onChange={(e) => props.onMove(Number(e.target.value))} title="Move paragraph">
          <option value="">Move to…</option>
          {Array.from({ length: count }, (_, i) => i).filter((i) => i !== index).map((i) => <option key={i} value={i}>position {i + 1}</option>)}
        </select>
        <button className="danger" disabled={busy} onClick={(e) => { e.stopPropagation(); props.onDelete(); }} title="Delete paragraph">Delete</button>
      </header>
      <div className="card-body">
        <div className="card-text" onClick={(e) => e.stopPropagation()}>
          {textMode === "annotated"
            ? <AnnotatedSource text={props.paragraph.annotated} />
            : <ParagraphText extracted={extracted} highlightSpans={hl?.spans ?? []}
                onSpanSelect={props.onSelectSpan} onEntityClick={props.onSelectNode} onRelationClick={props.onSelectEdge} />}
          {evaluation && !evaluation.valid && <ul className="issues">{evaluation.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
        </div>
        <div className="card-graph" onClick={(e) => e.stopPropagation()}>
          <GraphView graph={graph} highlightNodes={hl?.nodeIds} highlightEdges={hl?.edgeIds}
            onNodeClick={(id) => { props.onSelectNode(id); setMenu({ kind: "node", id }); }}
            onEdgeClick={(id) => { props.onSelectEdge(id); setMenu({ kind: "edge", id }); }} />
          {menu && (
            <div className="followup">
              <span>Ask about <b>{label}</b>:</span>
              {(Object.keys(FOLLOW_UP_KINDS) as FollowUpKind[]).map((k) => (
                <button key={k} disabled={busy} onClick={() => { props.onFollowUp(menu, k); setMenu(null); }}>{FOLLOW_UP_KINDS[k]}</button>
              ))}
              <button className="ghost" onClick={() => setMenu(null)}>×</button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
