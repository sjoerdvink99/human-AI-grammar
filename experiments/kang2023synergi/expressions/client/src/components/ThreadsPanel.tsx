// Process 3 (select thread -> supporting contexts) and process 4 (select nodes -> compose outline).
import { useState } from "react";
import type { CitationContext, ThreadNode, ThreadResult } from "../../../shared/types";
import { findThread, selectSupportingContexts } from "../tool6";
import { ContextCard } from "./ContextCard";

interface Props {
  runs: ThreadResult[];
  activeRun: number;
  contexts: Record<string, CitationContext>;
  selectedThreadId?: string;
  selectedNodes: string[];
  relabeling: boolean;
  onSetRun: (i: number) => void;
  onSelectThread: (id?: string) => void;
  onToggleNode: (key: string) => void;
  onAddSelected: () => void;
  onRelabel: () => void;
}

function ThreadRow(props: {
  node: ThreadNode;
  depth: number;
  selectedThreadId?: string;
  selectedNodes: string[];
  onSelectThread: (id: string) => void;
  onToggleNode: (key: string) => void;
}) {
  const { node, depth } = props;
  const [open, setOpen] = useState(depth < 1);
  const key = `t:${node.id}`;
  return (
    <li>
      <div
        className={`thread-row ${props.selectedThreadId === node.id ? "active" : ""}`}
        style={{ paddingLeft: depth * 16 }}
        draggable
        onDragStart={(e) => e.dataTransfer.setData("text/x-thread", node.id)}
      >
        <button className="caret" onClick={() => setOpen(!open)} disabled={!node.children.length}>
          {node.children.length ? (open ? "▾" : "▸") : "·"}
        </button>
        <input type="checkbox" checked={props.selectedNodes.includes(key)} onChange={() => props.onToggleNode(key)} title="Select for outline" />
        <span className="thread-label" onClick={() => props.onSelectThread(node.id)} title={node.summary}>
          {node.label}
        </span>
        <span className="count">{node.contextIds.length}</span>
      </div>
      {open && node.children.length > 0 && (
        <ul>
          {node.children.map((c) => (
            <ThreadRow key={c.id} {...props} node={c} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function ThreadsPanel(p: Props) {
  const run = p.runs[p.activeRun];
  const [showDetails, setShowDetails] = useState(false);
  if (!run)
    return (
      <section className="panel threads">
        <div className="panel-head">
          <h3>Threads</h3>
        </div>
        <div className="empty">Select clips and press “Find threads”. The system follows their references through the citation graph and groups what other papers say about them into threads.</div>
      </section>
    );
  const thread = findThread(run.hierarchy, p.selectedThreadId);
  const supporting = selectSupportingContexts(thread, p.contexts);
  return (
    <section className="panel threads">
      <div className="panel-head">
        <h3>Threads</h3>
        {p.runs.length > 1 && (
          <select value={p.activeRun} onChange={(e) => p.onSetRun(Number(e.target.value))}>
            {p.runs.map((r, i) => (
              <option key={i} value={i}>
                Round {i + 1} ({r.clipIds.length} clips)
              </option>
            ))}
          </select>
        )}
        <button onClick={p.onRelabel} disabled={p.relabeling} title="Ask the model for new thread labels">
          {p.relabeling ? "Relabeling…" : "↻ Relabel"}
        </button>
        <button className="primary" disabled={!p.selectedNodes.length} onClick={p.onAddSelected}>
          Add {p.selectedNodes.length || ""} to outline →
        </button>
      </div>
      <div className="details-toggle" onClick={() => setShowDetails(!showDetails)}>
        {showDetails ? "▾" : "▸"} {run.seedReferences.length} seeds · {run.graphStats.nodes} papers in graph · {run.sourceDocuments.length} full texts ·{" "}
        {Object.keys(run.contexts).length} relevant citation contexts
      </div>
      {showDetails && (
        <div className="details">
          <b>Seed references</b>
          <ol>{run.seedReferences.map((s) => <li key={s.id}>{s.title} {s.year && `(${s.year})`}</li>)}</ol>
          <b>Ranked papers</b>
          <ol>
            {run.rankedPapers.slice(0, 15).map((r) => (
              <li key={r.work.id}>
                <span className="bar" style={{ width: `${(r.score / run.rankedPapers[0].score) * 60}px` }} /> {r.work.title}
                {r.isSeed ? " (seed)" : ""}
              </li>
            ))}
          </ol>
          <b>Source documents</b>
          <ol>{run.sourceDocuments.map((d) => <li key={d.id}>{d.title}</li>)}</ol>
        </div>
      )}
      <ul className="thread-tree">
        {(run.hierarchy.children.length ? run.hierarchy.children : [run.hierarchy]).map((c) => (
          <ThreadRow
            key={c.id}
            node={c}
            depth={0}
            selectedThreadId={p.selectedThreadId}
            selectedNodes={p.selectedNodes}
            onSelectThread={p.onSelectThread}
            onToggleNode={p.onToggleNode}
          />
        ))}
      </ul>
      <div className="supporting">
        {thread ? (
          <>
            <h4>{thread.label}</h4>
            {thread.summary && <p className="summary">{thread.summary}</p>}
            {supporting.map((c) => (
              <ContextCard key={c.id} ctx={c} selected={p.selectedNodes.includes(`c:${c.id}`)} onToggle={() => p.onToggleNode(`c:${c.id}`)} />
            ))}
          </>
        ) : (
          <div className="empty">Click a thread to see the citation sentences that support it. Tick threads or sentences, or drag them, to build your outline.</div>
        )}
      </div>
    </section>
  );
}
