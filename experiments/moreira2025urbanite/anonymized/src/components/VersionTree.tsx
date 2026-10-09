// Process 12: tool extract r8 → r28, tool compose r28 → r29, human select r30, tool select → r8_3.
import { useMemo } from 'react';
import { composeVersionTree, extractHistory, restoreVersion } from '../lib/versions.ts';
import { usePlan } from '../state.ts';
import { NodeLinkView } from './NodeLinkView.tsx';

export function VersionTreePanel() {
  const { state, update } = usePlan();
  const r8 = state.r8!;
  const r29 = useMemo(() => composeVersionTree(extractHistory(r8), r8.version), [r8]);
  if (r29.nodes.length < 2) return null;
  const positions = new Map(r29.nodes.map((n) => [n.id, { x: n.depth, y: n.row }]));
  const pick = (versionId: string) => {
    if (versionId === r8.version) return;
    update({ r8: restoreVersion(r8, { versionId }) });
  };
  return (
    <section className="panel">
      <h2>Workflow versions <span className="id">r29</span></h2>
      <div className="muted small">Click a version to make it the current workflow (restoring creates a new version).</div>
      <NodeLinkView
        nodeWidth={150}
        positions={positions}
        nodes={r29.nodes.map((n, i) => ({ id: n.id, label: `v${i + 1} · ${n.label}`, sub: `${n.stepCount} steps${n.current ? ' · current' : ''}`, tone: n.current ? 'accent' : 'default' }))}
        edges={r29.links}
        selected={r8.version}
        onClick={pick}
      />
    </section>
  );
}
