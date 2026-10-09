import { MODEL_IDS, MODEL_LABELS, type ModelId, type MonoSample } from '../shared/types.ts';
import { METRIC_LABELS, type NumericMetricKey } from '../shared/metrics.ts';
import { CATEGORICAL, categoricalScale, sequentialScale, type ColorScale } from './colors.ts';
import type { MonoAnalysis } from './analysis.tsx';
import type { ViewSettings } from './store.ts';
import { sizeScale } from './components/ViewSettingsPanel.tsx';

export const MONO_COLOR_OPTIONS = (clusters: boolean): [string, string][] => [
  ['model', 'Model'],
  ['temperature', 'Temperature'],
  ['session', 'Session'],
  ...(clusters ? ([['cluster', 'Cluster']] as [string, string][]) : []),
  ...(Object.entries(METRIC_LABELS) as [string, string][]),
];

export const clusterColor = (c: number) => CATEGORICAL[c % CATEGORICAL.length];

/** Resolves the composer's view_settings into color/size functions for the monophonic overview. */
export function monoEncoding(a: MonoAnalysis, vs: ViewSettings) {
  const s = a.samples;
  let scale: ColorScale;
  let value: (x: MonoSample) => string | number;
  let format: ((v: string | number) => string) | undefined;
  if (vs.colorBy === 'model') {
    value = (x) => x.model;
    format = (v) => MODEL_LABELS[v as keyof typeof MODEL_LABELS] ?? String(v);
    scale = { ...categoricalScale(s.map(value), 'Model'), color: (v) => CATEGORICAL[MODEL_IDS.indexOf(v as ModelId)] };
  } else if (vs.colorBy === 'temperature') {
    value = (x) => x.temperature;
    scale = categoricalScale(s.map(value), 'Temperature');
  } else if (vs.colorBy === 'session') {
    value = (x) => x.session;
    format = (v) => `Session ${v}`;
    scale = categoricalScale(s.map(value), 'Session');
  } else if (vs.colorBy === 'cluster' && a.clusterLabels) {
    value = (x) => a.clusterLabels!.get(x.id) ?? 0;
    format = (v) => `Cluster ${Number(v) + 1}`;
    scale = { ...categoricalScale(s.map(value), 'Cluster'), color: (v) => clusterColor(Number(v)) };
  } else {
    const key = (vs.colorBy in METRIC_LABELS ? vs.colorBy : 'density') as NumericMetricKey;
    value = (x) => a.metrics.get(x.id)?.[key] ?? 0;
    scale = sequentialScale(s.map((x) => Number(value(x))), METRIC_LABELS[key]);
  }
  const sizeKey = vs.sizeBy in METRIC_LABELS ? (vs.sizeBy as NumericMetricKey) : null;
  const sz = sizeKey ? sizeScale(s.map((x) => a.metrics.get(x.id)?.[sizeKey] ?? 0)) : () => 1;
  return {
    scale,
    format,
    colorOf: (x: MonoSample) => scale.color(value(x)),
    sizeOf: (x: MonoSample) => (sizeKey ? sz(a.metrics.get(x.id)?.[sizeKey] ?? 0) : 1),
  };
}

export function sampleTooltip(x: MonoSample, a: MonoAnalysis): string {
  const m = a.metrics.get(x.id);
  const c = a.clusterLabels?.get(x.id);
  return [
    `${x.id} · ${MODEL_LABELS[x.model]} · T=${x.temperature}`,
    m ? `${m.noteCount} notes · density ${m.density.toFixed(2)} · key ${m.key}` : '',
    m ? `range ${m.pitchRange} st · steps ${(m.stepRatio * 100).toFixed(0)}% · primer sim ${m.primerSimilarity.toFixed(2)}` : '',
    c !== undefined ? `cluster ${c + 1}` : '',
    x.version > 2 ? `adjusted (v${x.version})` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
