/** r1: the collection of tables the user can choose from. */
import { gaussian, makeRng } from './random';

export interface Dataset {
  name: string;
  description: string;
  columns: string[];
  rows: number[][];
}

interface SemSpec {
  name: string;
  description: string;
  columns: string[];
  /** child → list of [parent, weight]; columns must be listed in a topological order */
  eqs: Record<string, [string, number][]>;
  n: number;
  seed: number;
}

/** Sample a linear-Gaussian structural equation model. */
function sampleSem(spec: SemSpec): Dataset {
  const rng = makeRng(spec.seed);
  const idx = Object.fromEntries(spec.columns.map((c, i) => [c, i]));
  const rows: number[][] = [];
  for (let t = 0; t < spec.n; t++) {
    const r = Array(spec.columns.length).fill(0);
    spec.columns.forEach((c, i) => {
      let v = gaussian(rng);
      for (const [p, w] of spec.eqs[c] ?? []) v += w * r[idx[p]];
      r[i] = Math.round(v * 1000) / 1000;
    });
    rows.push(r);
  }
  return { name: spec.name, description: spec.description, columns: spec.columns, rows };
}

export const builtinDatasets: Dataset[] = [
  sampleSem({
    name: 'Summer days',
    description: 'Daily temperature, ice-cream sales, swimmers and sunburn reports (synthetic).',
    columns: ['Temperature', 'IceCream', 'Swimmers', 'Sunburn', 'Drownings'],
    eqs: {
      IceCream: [['Temperature', 0.8]],
      Swimmers: [['Temperature', 0.9]],
      Sunburn: [['Swimmers', 0.6], ['Temperature', 0.4]],
      Drownings: [['Swimmers', 0.7]],
    },
    n: 400,
    seed: 11,
  }),
  sampleSem({
    name: 'Student wellbeing',
    description: 'Sleep, coffee, study hours, stress and exam grade for students (synthetic).',
    columns: ['Sleep', 'Coffee', 'StudyHours', 'Stress', 'Focus', 'Grade'],
    eqs: {
      Coffee: [['Sleep', -0.7]],
      StudyHours: [['Coffee', 0.4]],
      Stress: [['StudyHours', 0.5], ['Sleep', -0.5]],
      Focus: [['Coffee', 0.5], ['Stress', -0.6]],
      Grade: [['StudyHours', 0.7], ['Focus', 0.6]],
    },
    n: 500,
    seed: 23,
  }),
  sampleSem({
    name: 'Supply chain',
    description: 'Weekly demand, orders, inventory, delays and revenue for a retailer (synthetic).',
    columns: ['Promotion', 'Demand', 'Orders', 'SupplierDelay', 'Inventory', 'Stockouts', 'Revenue'],
    eqs: {
      Demand: [['Promotion', 0.8]],
      Orders: [['Demand', 0.7]],
      Inventory: [['Orders', 0.6], ['SupplierDelay', -0.7]],
      Stockouts: [['Demand', 0.5], ['Inventory', -0.8]],
      Revenue: [['Demand', 0.6], ['Stockouts', -0.5], ['Promotion', -0.3]],
    },
    n: 600,
    seed: 37,
  }),
];

/** Parse a CSV with a header row; keeps numeric columns only, drops incomplete rows. */
export function parseCsv(name: string, text: string): Dataset {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length);
  if (lines.length < 3) throw new Error('CSV needs a header and at least two data rows.');
  const split = (l: string) => l.split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
  const header = split(lines[0]);
  const raw = lines.slice(1).map(split);
  const numericCols = header
    .map((_, j) => j)
    .filter((j) => raw.filter((r) => r[j] !== '' && Number.isFinite(Number(r[j]))).length >= raw.length * 0.9);
  if (numericCols.length < 2) throw new Error('CSV needs at least two numeric columns.');
  if (numericCols.length > 15) throw new Error('At most 15 numeric columns are supported.');
  const rows = raw
    .map((r) => numericCols.map((j) => Number(r[j])))
    .filter((r) => r.every((v) => Number.isFinite(v)) && r.length === numericCols.length);
  return {
    name,
    description: `Uploaded file, ${rows.length} rows, ${numericCols.length} numeric columns.`,
    columns: numericCols.map((j) => header[j] || `col${j}`),
    rows,
  };
}
