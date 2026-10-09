import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { Melody, MonoSample, PolySample } from '../shared/types.ts';
import { computeMetrics, type Metrics } from '../shared/metrics.ts';
import { melodyDistance, similarityMatrix } from '../shared/similarity.ts';
import { mdsLayout } from '../shared/layout.ts';
import { clusterSamples } from '../shared/cluster.ts';
import { computePolyMetrics, polySimilarityMatrix, sharedVoiceLinks, type PolyMetrics, type VoiceLink } from '../shared/polyphony.ts';
import { useStore } from './store.ts';

export interface MonoAnalysis {
  samples: MonoSample[]; // current collection (active sessions)
  primers: Map<number, Melody>;
  metrics: Map<string, Metrics>; // music_metrics
  dist: number[][]; // similarities (distance form)
  index: Map<string, number>;
  layout: Map<string, { x: number; y: number }>; // layout
  clusterLabels: Map<string, number> | null; // cluster_labels
  clusterCount: number;
}

export interface PolyAnalysis {
  samples: PolySample[];
  metrics: Map<string, PolyMetrics>; // polyphonic_metrics
  dist: number[][]; // polyphonic_similarities
  links: VoiceLink[]; // shared_voice_links
  layout: Map<string, { x: number; y: number }>; // polyphonic_layout
  stale: boolean;
}

const Ctx = createContext<{ mono: MonoAnalysis; poly: PolyAnalysis } | null>(null);

export function collectionSignature(samples: MonoSample[]): string {
  return samples.map((s) => `${s.id}@${s.version}`).join(',');
}

/** Runs the deterministic tool steps of processes 2, 3 and 4 whenever their inputs change. */
export function AnalysisProvider({ children }: { children: ReactNode }) {
  const allSamples = useStore((s) => s.samples);
  const sessions = useStore((s) => s.sessions);
  const activeSessions = useStore((s) => s.activeSessions);
  const clustering = useStore((s) => s.clustering);
  const polySamples = useStore((s) => s.polySamples);
  const polySig = useStore((s) => s.polySourceSignature);

  const samples = useMemo(() => allSamples.filter((s) => activeSessions.includes(s.session)), [allSamples, activeSessions]);
  const primers = useMemo(() => new Map(sessions.map((s) => [s.id, s.primer])), [sessions]);
  // [tool extract] music_metrics
  const metrics = useMemo(() => computeMetrics(samples, primers), [samples, primers]);
  // [tool match] similarities
  const dist = useMemo(() => similarityMatrix(samples, melodyDistance), [samples]);
  const index = useMemo(() => new Map(samples.map((s, i) => [s.id, i])), [samples]);
  // [tool translate] layout
  const layout = useMemo(() => {
    const xy = mdsLayout(dist);
    return new Map(samples.map((s, i) => [s.id, xy[i]]));
  }, [dist, samples]);
  // [tool assign] cluster_labels (process 3, only when enabled)
  const clusterLabels = useMemo(() => {
    if (!clustering.enabled || samples.length === 0) return null;
    const labels = clusterSamples(dist, clustering);
    return new Map(samples.map((s, i) => [s.id, labels[i]]));
  }, [clustering, dist, samples]);
  const clusterCount = clusterLabels ? new Set(clusterLabels.values()).size : 0;

  // Process 4 tool steps
  const polyMetrics = useMemo(() => computePolyMetrics(polySamples), [polySamples]);
  const polyDist = useMemo(() => polySimilarityMatrix(polySamples, polyMetrics, index, dist), [polySamples, polyMetrics, index, dist]);
  const links = useMemo(() => sharedVoiceLinks(polySamples), [polySamples]);
  const polyLayout = useMemo(() => {
    const xy = mdsLayout(polyDist);
    return new Map(polySamples.map((p, i) => [p.id, xy[i]]));
  }, [polyDist, polySamples]);

  const value = useMemo(
    () => ({
      mono: { samples, primers, metrics, dist, index, layout, clusterLabels, clusterCount },
      poly: {
        samples: polySamples,
        metrics: polyMetrics,
        dist: polyDist,
        links,
        layout: polyLayout,
        stale: polySamples.length > 0 && polySig !== collectionSignature(samples),
      },
    }),
    [samples, primers, metrics, dist, index, layout, clusterLabels, clusterCount, polySamples, polyMetrics, polyDist, links, polyLayout, polySig],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAnalysis() {
  const v = useContext(Ctx);
  if (!v) throw new Error('AnalysisProvider missing');
  return v;
}
