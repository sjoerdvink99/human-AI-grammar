// Process 12: provenance tree (history) with selection (selected_revision) and restore.
import { useMemo, useState } from 'react';
import type { History, Snapshot } from '../types';

export function ProvenancePanel({ history, busy, onRestore }: { history: History; busy?: string; onRestore: (id: string) => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const layout = useMemo(() => layoutTree(history.snapshots), [history.snapshots]);
  const sel = history.snapshots.find((s) => s.id === selected);
  const DX = 30, DY = 26;
  const width = Math.max(200, (layout.maxDepth + 1) * DX + 40);
  const height = Math.max(40, (layout.lanes + 0) * DY + 20);

  return (
    <div className="provenance">
      <div className="prov-tree">
        {!history.snapshots.length && <div className="muted">No versions yet. Every accepted suggestion and every edit to the task, a subtask or a node records a version here.</div>}
        <svg width={width} height={height}>
          {history.snapshots.map((s) => {
            const p = layout.pos[s.id];
            const parent = s.parentId ? layout.pos[s.parentId] : null;
            if (!parent) return null;
            const x1 = 20 + parent.depth * DX, y1 = 14 + parent.lane * DY, x2 = 20 + p.depth * DX, y2 = 14 + p.lane * DY;
            return <path key={`l${s.id}`} d={`M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`} className="prov-link" />;
          })}
          {history.snapshots.map((s, i) => {
            const p = layout.pos[s.id];
            const isCur = s.id === history.currentId;
            return (
              <g key={s.id} transform={`translate(${20 + p.depth * DX},${14 + p.lane * DY})`} className="prov-node" onClick={() => setSelected(s.id)}>
                <title>{`#${i + 1} ${s.action}\n${new Date(s.time).toLocaleString()}`}</title>
                <circle r={isCur ? 9 : 7} className={`${isCur ? 'current' : ''} ${s.id === selected ? 'selected' : ''} ${kindOf(s.action)}`} />
                <text y={4} textAnchor="middle">{i + 1}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="prov-detail">
        {sel ? (
          <>
            <div>
              <b>#{history.snapshots.indexOf(sel) + 1}</b> {sel.action}
            </div>
            <div className="muted small">
              {new Date(sel.time).toLocaleString()} · {sel.dataflow.nodes.length} nodes, {sel.dataflow.edges.length} links
              {sel.id === history.currentId && ' · current version'}
            </div>
            <div className="small prov-task">{sel.task.text || <i>no task</i>}</div>
            <div className="small">{sel.dataflow.nodes.map((n) => `${n.id} ${n.label}`).join(' → ') || '—'}</div>
            <button className="primary" disabled={!!busy || sel.id === history.currentId} onClick={() => onRestore(sel.id)}>
              {busy ?? 'Restore / branch from this version'}
            </button>
          </>
        ) : (
          <div className="muted">Click a version to inspect it. Restoring makes it current; later edits branch from it.</div>
        )}
      </div>
    </div>
  );
}

function kindOf(action: string): string {
  if (/suggestion|generated dataflow/i.test(action)) return 'k-accept';
  if (/task/i.test(action)) return 'k-task';
  if (/subtask/i.test(action)) return 'k-subtask';
  return 'k-node';
}

function layoutTree(snaps: Snapshot[]) {
  const children = new Map<string | null, Snapshot[]>();
  for (const s of snaps) children.set(s.parentId, [...(children.get(s.parentId) ?? []), s]);
  const ids = new Set(snaps.map((s) => s.id));
  const roots = snaps.filter((s) => !s.parentId || !ids.has(s.parentId));
  const pos: Record<string, { depth: number; lane: number }> = {};
  let lanes = 0;
  let maxDepth = 0;
  const visit = (s: Snapshot, depth: number, lane: number) => {
    pos[s.id] = { depth, lane };
    maxDepth = Math.max(maxDepth, depth);
    const kids = children.get(s.id) ?? [];
    kids.forEach((k, i) => visit(k, depth + 1, i === 0 ? lane : lanes++));
  };
  for (const r of roots) visit(r, 0, lanes++);
  return { pos, lanes, maxDepth };
}
