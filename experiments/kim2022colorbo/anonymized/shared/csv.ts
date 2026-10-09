// r1 <-> CSV text.
import { CLASSES, ComponentClass, FEATURE_NAMES, TrainingRow } from './types.js';

export function toCsv(rows: TrainingRow[]): string {
  return [
    [...FEATURE_NAMES, 'label'].join(','),
    ...rows.map((r) => [...r.features.map((v) => +v.toFixed(3)), r.label].join(',')),
  ].join('\n');
}

export function parseCsv(text: string): TrainingRow[] {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) throw new Error('CSV needs a header and at least one row');
  const header = lines[0].split(',').map((s) => s.trim());
  const idx = FEATURE_NAMES.map((f) => header.indexOf(f));
  const li = header.indexOf('label');
  if (idx.some((i) => i < 0) || li < 0)
    throw new Error(`CSV header must contain ${[...FEATURE_NAMES, 'label'].join(', ')}`);
  return lines.slice(1).map((line, n) => {
    const cells = line.split(',').map((s) => s.trim());
    const features = idx.map((i) => Number(cells[i]));
    const label = cells[li] as ComponentClass;
    if (features.some((v) => !Number.isFinite(v))) throw new Error(`Row ${n + 2}: non-numeric feature`);
    if (!CLASSES.includes(label)) throw new Error(`Row ${n + 2}: unknown label "${label}"`);
    return { features, label };
  });
}
