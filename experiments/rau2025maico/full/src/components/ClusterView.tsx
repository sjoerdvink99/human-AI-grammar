import { useMemo } from 'react';
import { summarizeClusters } from '../../shared/cluster.ts';
import { useStore } from '../store.ts';
import { useAnalysis } from '../analysis.tsx';
import { clusterColor, sampleTooltip } from '../encoding.ts';
import { Overview, type Hull } from './Overview.tsx';
import { ClusterComparison } from './ClusterComparison.tsx';
import { SessionPicker } from './SessionPicker.tsx';

/** Process 3: clustering_settings → cluster_labels → cluster_view → selected_clusters → cluster_summaries → cluster_comparison */
export function ClusterView() {
  const { clustering, selectedClusters, set, viewSettings } = useStore();
  const { mono } = useAnalysis();
  const labels = mono.clusterLabels;
  const selClusters = selectedClusters.filter((c) => c < mono.clusterCount);

  const hulls: Hull[] = useMemo(() => {
    if (!labels) return [];
    return Array.from({ length: mono.clusterCount }, (_, c) => ({
      key: c,
      color: clusterColor(c),
      ids: mono.samples.filter((s) => labels.get(s.id) === c).map((s) => s.id),
      selected: selClusters.includes(c),
      label: `${c + 1}`,
    }));
  }, [labels, mono, selClusters]);

  // [tool extract] cluster_summaries
  const summaries = useMemo(() => (labels ? summarizeClusters(mono.samples, labels, mono.metrics, selClusters) : []), [labels, mono, selClusters]);

  const toggleCluster = (c: number, additive = true) =>
    set({ selectedClusters: selClusters.includes(c) ? selClusters.filter((x) => x !== c) : additive ? [...selClusters, c] : [c] });

  const points = mono.samples.map((s) => ({
    id: s.id,
    ...mono.layout.get(s.id)!,
    color: labels ? clusterColor(labels.get(s.id) ?? 0) : '#999',
    size: 1,
    glyph: { voices: [s.notes], length: s.length, chroma: mono.metrics.get(s.id)?.chroma ?? [] },
    tooltip: sampleTooltip(s, mono),
  }));
  const inSelected = new Set(labels ? mono.samples.filter((s) => selClusters.includes(labels.get(s.id)!)).map((s) => s.id) : []);

  return (
    <div className="cluster-layout">
      <aside className="panel side">
        <SessionPicker />
        <h2>Clustering</h2>
        <label className="check">
          <input type="checkbox" checked={clustering.enabled} onChange={(e) => set({ clustering: { ...clustering, enabled: e.target.checked }, selectedClusters: [] })} />
          Enable similarity-based clustering
        </label>
        <h3>Number of clusters: {clustering.k}</h3>
        <input type="range" min={2} max={12} value={clustering.k} onChange={(e) => set({ clustering: { ...clustering, k: Number(e.target.value) }, selectedClusters: [] })} />
        <h3>Linkage</h3>
        <div className="seg">
          {(['average', 'complete', 'single'] as const).map((l) => (
            <button key={l} className={clustering.linkage === l ? 'on' : ''} onClick={() => set({ clustering: { ...clustering, linkage: l }, selectedClusters: [] })}>
              {l}
            </button>
          ))}
        </div>
        <p className="muted small">Agglomerative clustering on the same pairwise melodic distances used for the layout.</p>
        {labels && (
          <>
            <h2>Clusters</h2>
            <p className="muted small">Click clusters (here or their hulls) to compare them.</p>
            {Array.from({ length: mono.clusterCount }, (_, c) => {
              const n = hulls[c]?.ids.length ?? 0;
              return (
                <div key={c} className={`cluster-row ${selClusters.includes(c) ? 'on' : ''}`} onClick={() => toggleCluster(c)}>
                  <span className="swatch" style={{ background: clusterColor(c) }} />
                  Cluster {c + 1}
                  <span className="bar" style={{ width: `${(n / Math.max(1, mono.samples.length)) * 120}px`, background: clusterColor(c) }} />
                  <span className="muted small">{n}</span>
                </div>
              );
            })}
            <button className="link" onClick={() => set({ viewSettings: { ...viewSettings, colorBy: 'cluster' }, tab: 'explore' })}>
              Color the Explore overview by cluster →
            </button>
          </>
        )}
      </aside>
      <main className="panel center">
        <h2>Cluster view</h2>
        {!labels ? (
          <p className="muted">Enable clustering to group related melodies.</p>
        ) : (
          <Overview
            points={points}
            glyphType="dot"
            selected={inSelected}
            marked={new Set()}
            onSelect={() => undefined}
            hulls={hulls}
            onHullClick={(c) => toggleCluster(c)}
            height={420}
          />
        )}
        <h2>Cluster comparison</h2>
        {summaries.length === 0 ? <p className="muted">Select one or more clusters.</p> : <ClusterComparison summaries={summaries} />}
      </main>
    </div>
  );
}
