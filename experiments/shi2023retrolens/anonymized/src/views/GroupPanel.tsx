// Process 5: (r5_2) -> [human select] -> r11* -> [human specify] -> r12 -> [tool_3 extract] -> r13*
//   -> [tool_3 compose] -> r14* -> [tool_3 evaluate] -> r15* -> [tool_3 rank] -> r16*
//   -> [human select] -> r17 -> [human modify] -> (r5_2)   (loop)
import { useMemo, useState } from "react";
import { CodeBlock } from "../components/CodeEditor";
import { collapseSubgraph, proposeGroups } from "../shared/tools/graphEngine";
import { OBJECTIVES, type GroupQuery, type SnippetSelection, type SubgraphSel } from "../shared/types";
import type { AppState } from "../state";

interface Props {
  app: AppState;
  selectedIds: string[];
  setSelectedIds: (ids: string[]) => void;
  setPreviewIds: (ids: string[]) => void;
}

export function GroupPanel({ app, selectedIds, setSelectedIds, setPreviewIds }: Props) {
  const fc = app.flowchart;
  const query = app.groupQuery; // r12
  const [proposal, setProposal] = useState<ReturnType<typeof proposeGroups> | null>(null);
  const [chosen, setChosen] = useState<SubgraphSel | null>(null); // r17
  const [groupName, setGroupName] = useState("");

  // r11*: code snippets of the selected nodes
  const selection: SnippetSelection[] = useMemo(
    () => selectedIds.map((id) => fc.nodes.find((n) => n.id === id)).filter(Boolean).map((n) => ({ nodeId: n!.id, code: n!.code })),
    [selectedIds, fc],
  );

  const setQuery = (q: Partial<GroupQuery>) => {
    app.setGroupQuery({ ...query, ...q });
    setProposal(null);
    setChosen(null);
    setPreviewIds([]);
  };

  const run = () => {
    const p = proposeGroups(fc, selection, query);
    setProposal(p);
    setChosen(null);
    setPreviewIds([]);
  };

  const choose = (c: SubgraphSel) => {
    setChosen(c);
    setPreviewIds(c.nodeIds);
    const labels = c.nodeIds.map((id) => fc.nodes.find((n) => n.id === id)?.label).filter(Boolean);
    setGroupName(labels.length ? `${labels[0]} …` : "");
  };

  const apply = () => {
    if (!chosen) return;
    const next = collapseSubgraph(fc, chosen, groupName);
    app.pushVersion({ tag: "r5_2", note: `grouped ${chosen.nodeIds.length} nodes into "${groupName || "group"}"`, flowchart: next });
    setSelectedIds([]);
    setPreviewIds([]);
    setProposal(null);
    setChosen(null);
  };

  if (!fc.nodes.length) return <p className="muted">Generate a flowchart first.</p>;

  return (
    <div className="group-panel">
      <section>
        <h4>1 · Select code in the flowchart</h4>
        <p className="muted small">Click nodes in the flowchart; shift/⌘-click to add more.</p>
        {selection.length === 0 && <p className="hint">No nodes selected.</p>}
        <div className="snippets">
          {selection.map((s) => {
            const n = fc.nodes.find((x) => x.id === s.nodeId)!;
            return (
              <div key={s.nodeId} className="snippet">
                <div className="snippet-head">
                  <b>{n.label}</b>
                  <button className="link" onClick={() => setSelectedIds(selectedIds.filter((x) => x !== s.nodeId))}>
                    remove
                  </button>
                </div>
                {s.code ? <CodeBlock code={s.code} language={app.analysis.language} /> : <span className="muted small">(no code)</span>}
              </div>
            );
          })}
        </div>
      </section>

      <section>
        <h4>2 · Specify the grouping</h4>
        <div className="query">
          <label>
            Neighbourhood (hops)
            <input type="range" min={0} max={3} value={query.hops} onChange={(e) => setQuery({ hops: Number(e.target.value) })} />
            <span>{query.hops}</span>
          </label>
          <label>
            Max group size
            <input type="range" min={2} max={30} value={query.maxSize} onChange={(e) => setQuery({ maxSize: Number(e.target.value) })} />
            <span>{query.maxSize}</span>
          </label>
          <div className="field" role="group">
            Optimise for
            <span className="segmented">
              {OBJECTIVES.map((o) => (
                <button key={o} type="button" className={query.objective === o ? "on" : ""} onClick={() => setQuery({ objective: o })}>
                  {o}
                </button>
              ))}
            </span>
          </div>
        </div>
        <button className="primary" disabled={!selection.length} onClick={run}>
          Find candidate groups
        </button>
      </section>

      {proposal && (
        <section>
          <h4>3 · Pick a ranked group</h4>
          <p className="muted small">
            extracted {proposal.extracted.length} → composed {proposal.composed.length} → evaluated → top {proposal.ranked.length}
          </p>
          {proposal.ranked.length === 0 && <p className="hint">No connected group of 2+ nodes fits. Increase hops or max size.</p>}
          <ol className="ranked">
            {proposal.ranked.map((c, i) => {
              const sc = proposal.scores[i];
              return (
                <li
                  key={c.id}
                  className={chosen?.id === c.id ? "on" : ""}
                  onClick={() => choose(c)}
                  onMouseEnter={() => setPreviewIds(c.nodeIds)}
                  onMouseLeave={() => setPreviewIds(chosen?.nodeIds ?? [])}
                >
                  <div className="ranked-head">
                    <span>{c.nodeIds.length} nodes</span>
                    <span className="score">
                      <span className="score-bar">
                        <span style={{ width: `${sc.score * 100}%` }} />
                      </span>
                      {sc.score.toFixed(2)}
                    </span>
                  </div>
                  <div className="muted small">
                    cohesion {sc.cohesion.toFixed(2)} · compactness {sc.compactness.toFixed(2)} · coverage {sc.coverage.toFixed(2)}
                  </div>
                  <div className="muted small ellipsis">{c.origin}</div>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {chosen && (
        <section>
          <h4>4 · Collapse into a group node</h4>
          <input className="full" value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="group name" />
          <button className="primary" onClick={apply}>
            Collapse {chosen.nodeIds.length} nodes
          </button>
        </section>
      )}
    </div>
  );
}
