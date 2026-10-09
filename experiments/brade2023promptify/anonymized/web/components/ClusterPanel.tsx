// Processes 13 and 14: per-cluster keyword (r38*) and caption-term (r39*) summaries; select cluster r40 -> terms r41/r42 -> picks r43 -> rewrite r16_4.
import { useMemo } from 'react';
import type { Store } from '../state';
import { runClusterRefine } from '../flows';
import { composeRecords, extractClusterTerms } from '../tools/clusters';
import { Section, Spinner, Chip, CLUSTER_COLORS, toggle, type Runner } from '../ui';

export function ClusterPanel({ store, runner }: { store: Store; runner: Runner }) {
  const { state: s, update } = store;
  const ids = s.images.map((im) => im.id).filter((id) => s.clusters[id] !== undefined);
  const { keywordTerms, captionTerms } = useMemo(
    () => extractClusterTerms(composeRecords(ids, s.clusters, s.captions, s.keywords)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids.join(), s.clusters, s.captions, s.keywords]);
  if (!ids.length) return null;

  const sel = s.selectedCluster;
  const kw = keywordTerms.find((c) => c.cluster === sel)?.terms ?? [];   // r41*
  const cap = captionTerms.find((c) => c.cluster === sel)?.terms ?? [];  // r42*

  return (
    <Section title="Clusters">
      <div className="cluster-list">
        {keywordTerms.map((c) => (
          <button key={c.cluster} className={`cluster-row${sel === c.cluster ? ' active' : ''}`}
            onClick={() => update((cur) => ({ selectedCluster: cur.selectedCluster === c.cluster ? null : c.cluster, clusterPicks: [] }))}>
            <span className="dot" style={{ background: CLUSTER_COLORS[c.cluster % CLUSTER_COLORS.length] }} />
            <b>Cluster {c.cluster + 1}</b>
            <span className="muted small">{c.terms.slice(0, 4).map((t) => t.term).join(', ') || 'analyzing…'}</span>
          </button>
        ))}
      </div>
      {sel !== null && (
        <>
          <div className="muted small">Keywords in this cluster (count of images)</div>
          <div className="chips">
            {kw.map((t) => <Chip key={t.term} active={s.clusterPicks.includes(t.term)} onClick={() => update((cur) => ({ clusterPicks: toggle(cur.clusterPicks, t.term) }))}>{t.term} <sup>{t.count}</sup></Chip>)}
          </div>
          <div className="muted small">Words from captions</div>
          <div className="chips">
            {cap.slice(0, 15).map((t) => <Chip key={t.term} active={s.clusterPicks.includes(t.term)} onClick={() => update((cur) => ({ clusterPicks: toggle(cur.clusterPicks, t.term) }))}>{t.term} <sup>{t.count}</sup></Chip>)}
          </div>
          <div className="row">
            <button disabled={!s.clusterPicks.length || runner.busy.refineCluster} onClick={() => runner.run('refineCluster', () => runClusterRefine(store, 'more'))}>
              {runner.busy.refineCluster ? <Spinner /> : 'More like this'}
            </button>
            <button disabled={!s.clusterPicks.length || runner.busy.refineCluster} onClick={() => runner.run('refineCluster', () => runClusterRefine(store, 'less'))}>
              Less like this
            </button>
          </div>
        </>
      )}
    </Section>
  );
}
