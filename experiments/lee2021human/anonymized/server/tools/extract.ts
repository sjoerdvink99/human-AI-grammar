// tool_1 extract — deterministic feature extraction.
// Process 1: r1 (corpus) → r3 (feature table).   Process 2: r5 + r6 + r7 → r9 (data) + r10 (chart).
import type { CorpusRow, FeatureRow, FeatureVector, FieldMeta, Row, VegaLiteSpec } from '../../shared/types';

export const DATA_FEATURES = ['log_rows', 'n_fields', 'frac_numeric', 'frac_described', 'missing_rate'] as const;
export const CHART_FEATURES = [
  'mark_bar', 'mark_line', 'mark_point', 'mark_arc', 'mark_area', 'mark_other',
  'n_encodings', 'x_nominal', 'x_temporal', 'x_quantitative', 'y_quantitative',
  'has_color', 'color_quantitative', 'log_color_cardinality', 'log_x_cardinality',
  'max_x_label_len', 'has_title', 'zero_baseline_ok', 'log_aspect_ratio', 'point_density',
  'rainbow_scheme', 'has_tooltip',
] as const;
export const FEATURE_NAMES: string[] = [...DATA_FEATURES, ...CHART_FEATURES];

const RAINBOW = new Set(['rainbow', 'sinebow', 'turbo', 'spectral', 'category10']);

export function markType(spec: VegaLiteSpec): string {
  const m = spec.mark;
  return typeof m === 'string' ? m : (m?.type ?? 'unknown');
}

export function fieldType(spec: VegaLiteSpec, channel: string, meta: FieldMeta[] = []): string | undefined {
  const enc = spec.encoding?.[channel];
  if (!enc) return undefined;
  if (enc.type) return enc.type;
  if (enc.aggregate === 'count') return 'quantitative';
  return meta.find((m) => m.field === enc.field)?.type;
}

export function cardinality(rows: Row[], field: string | undefined): number {
  if (!field) return 0;
  return new Set(rows.map((r) => String(r[field]))).size;
}

export function dims(spec: VegaLiteSpec): { w: number; h: number } {
  const w = typeof spec.width === 'number' ? spec.width : 300;
  const h = typeof spec.height === 'number' ? spec.height : 200;
  return { w, h };
}

/** True when a bar/area chart keeps the quantitative axis at zero (or the mark doesn't need it). */
export function zeroBaselineOk(spec: VegaLiteSpec): boolean {
  const mark = markType(spec);
  if (mark !== 'bar' && mark !== 'area') return true;
  for (const ch of ['x', 'y']) {
    const enc = spec.encoding?.[ch];
    if (!enc || enc.type !== 'quantitative') continue;
    if (enc.scale?.zero === false) return false;
    const d = enc.scale?.domain;
    if (Array.isArray(d) && typeof d[0] === 'number' && d[0] > 0) return false;
  }
  return true;
}

export function extractDataFeatures(rows: Row[], meta: FieldMeta[] = []): FeatureVector {
  const fields = rows.length ? Object.keys(rows[0]) : meta.map((m) => m.field);
  const numeric = fields.filter((f) => rows.every((r) => r[f] == null || typeof r[f] === 'number'));
  let missing = 0;
  for (const r of rows) for (const f of fields) if (r[f] == null || r[f] === '') missing++;
  const described = fields.filter((f) => (meta.find((m) => m.field === f)?.description ?? '').trim().length > 0);
  return {
    log_rows: round(Math.log10(rows.length + 1)),
    n_fields: fields.length,
    frac_numeric: round(fields.length ? numeric.length / fields.length : 0),
    frac_described: round(fields.length ? described.length / fields.length : 0),
    missing_rate: round(rows.length && fields.length ? missing / (rows.length * fields.length) : 0),
  };
}

export function extractChartFeatures(spec: VegaLiteSpec, rows: Row[], meta: FieldMeta[] = []): FeatureVector {
  const mark = markType(spec);
  const enc = spec.encoding ?? {};
  const xType = fieldType(spec, 'x', meta);
  const yType = fieldType(spec, 'y', meta);
  const colorType = fieldType(spec, 'color', meta);
  const colorCard = enc.color?.field ? cardinality(rows, enc.color.field) : 0;
  const xCard = enc.x?.field && xType !== 'quantitative' ? cardinality(rows, enc.x.field) : 0;
  const xLabelLen =
    enc.x?.field && xType !== 'quantitative'
      ? Math.max(0, ...rows.map((r) => String(r[enc.x.field] ?? '').length))
      : 0;
  const { w, h } = dims(spec);
  const scheme = String(enc.color?.scale?.scheme ?? '').toLowerCase();
  const known = ['bar', 'line', 'point', 'circle', 'arc', 'area'];
  return {
    mark_bar: +(mark === 'bar'),
    mark_line: +(mark === 'line'),
    mark_point: +(mark === 'point' || mark === 'circle'),
    mark_arc: +(mark === 'arc'),
    mark_area: +(mark === 'area'),
    mark_other: +!known.includes(mark),
    n_encodings: Object.keys(enc).length,
    x_nominal: +(xType === 'nominal' || xType === 'ordinal'),
    x_temporal: +(xType === 'temporal'),
    x_quantitative: +(xType === 'quantitative'),
    y_quantitative: +(yType === 'quantitative'),
    has_color: +!!enc.color,
    color_quantitative: +(colorType === 'quantitative'),
    log_color_cardinality: round(Math.log2(colorCard + 1)),
    log_x_cardinality: round(Math.log2(xCard + 1)),
    max_x_label_len: xLabelLen,
    has_title: +!!spec.title,
    zero_baseline_ok: +zeroBaselineOk(spec),
    log_aspect_ratio: round(Math.log2(w / h)),
    point_density: round(rows.length / ((w * h) / 1000)),
    rainbow_scheme: +RAINBOW.has(scheme),
    has_tooltip: +!!enc.tooltip,
  };
}

/** Process 2 form: r5 + r6 + r7 → r9 + r10. */
export function extractFeatures(spec: VegaLiteSpec, rows: Row[], meta: FieldMeta[] = []) {
  return { dataFeatures: extractDataFeatures(rows, meta), chartFeatures: extractChartFeatures(spec, rows, meta) };
}

/** Process 1 form: r1 → r3. */
export function extractFeatureTable(corpus: CorpusRow[]): FeatureRow[] {
  return corpus.map((c) => {
    const rows: Row[] = c.spec.data?.values ?? [];
    const { dataFeatures, chartFeatures } = extractFeatures(c.spec, rows, c.fieldMeta ?? []);
    return { id: c.id, ...dataFeatures, ...chartFeatures };
  });
}

function round(x: number) {
  return Math.round(x * 1000) / 1000;
}
