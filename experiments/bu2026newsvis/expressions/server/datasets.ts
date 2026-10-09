import type { Script, Table, TimeRange } from '../shared/types.ts';

/**
 * Bundled demo data for tool_2 match. Monthly series 2015-01 … 2025-12 built from
 * approximate yearly anchor values with small deterministic noise. Demo data only —
 * not an authoritative source.
 */
interface SeriesDef { id: string; name: string; unit: string; aliases: string[]; anchors: number[]; noise: number; extra?: Record<string, number> }

const YEARS = Array.from({ length: 12 }, (_, i) => 2015 + i); // anchors are Jan of each year; 2026 closes the range
const SERIES: SeriesDef[] = [
  { id: 'sp500', name: 'S&P 500 index', unit: 'points', aliases: ['s&p', 's&p 500', 'sp500', 'stock', 'stocks', 'equity', 'equities', 'index', 'market', 'shares', 'wall street'], anchors: [2050, 1940, 2280, 2820, 2600, 3250, 3750, 4600, 3900, 4800, 5900, 6000], noise: 0.025 },
  { id: 'cpi_yoy', name: 'US CPI inflation (YoY)', unit: '%', aliases: ['inflation', 'cpi', 'consumer price', 'prices', 'price level', 'cost of living'], anchors: [-0.1, 1.4, 2.5, 2.1, 1.6, 2.5, 1.4, 7.5, 6.4, 3.1, 3.0, 2.8], noise: 0.04, extra: { '2020-05': 0.1, '2021-06': 5.4, '2022-06': 9.1, '2023-06': 3.0, '2024-06': 3.0 } },
  { id: 'fed_funds', name: 'Federal funds rate', unit: '%', aliases: ['fed', 'federal reserve', 'federal funds', 'interest rate', 'interest rates', 'policy rate', 'rate hike', 'rate cut', 'central bank', 'monetary policy'], anchors: [0.12, 0.36, 0.65, 1.41, 2.4, 1.55, 0.09, 0.08, 4.33, 5.33, 4.33, 3.9], noise: 0.0, extra: { '2020-03': 1.6, '2020-04': 0.05, '2022-03': 0.2, '2023-08': 5.33, '2024-08': 5.33, '2024-10': 4.83 } },
  { id: 'unemployment', name: 'US unemployment rate', unit: '%', aliases: ['unemployment', 'jobs', 'jobless', 'labor market', 'labour market', 'employment', 'payrolls'], anchors: [5.7, 4.9, 4.7, 4.0, 4.0, 3.5, 6.4, 4.0, 3.4, 3.7, 4.0, 4.3], noise: 0.02 },
  { id: 'us10y', name: 'US 10-year Treasury yield', unit: '%', aliases: ['treasury', 'treasuries', 'bond', 'bonds', 'yield', 'yields', '10-year', 'mortgage'], anchors: [1.9, 2.1, 2.4, 2.6, 2.7, 1.8, 1.1, 1.8, 3.5, 4.0, 4.6, 4.2], noise: 0.03 },
  { id: 'brent', name: 'Brent crude oil', unit: 'USD/bbl', aliases: ['oil', 'crude', 'brent', 'energy', 'opec', 'gasoline', 'fuel'], anchors: [48, 31, 55, 69, 60, 64, 55, 88, 83, 79, 79, 66], noise: 0.06 },
  { id: 'gold', name: 'Gold price', unit: 'USD/oz', aliases: ['gold', 'safe haven', 'precious metal', 'bullion'], anchors: [1250, 1100, 1190, 1330, 1290, 1560, 1860, 1820, 1920, 2040, 2700, 3300], noise: 0.02 },
  { id: 'bitcoin', name: 'Bitcoin price', unit: 'USD', aliases: ['bitcoin', 'btc', 'crypto', 'cryptocurrency', 'digital asset'], anchors: [220, 400, 1000, 10000, 3500, 9300, 33000, 38000, 23000, 43000, 94000, 90000], noise: 0.08 },
];

function rand(seed: number) {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

function monthly(def: SeriesDef): { date: string; value: number }[] {
  const r = rand(def.id.split('').reduce((a, c) => a + c.charCodeAt(0), 7));
  const idx = (d: string) => (Number(d.slice(0, 4)) - YEARS[0]) * 12 + Number(d.slice(5, 7)) - 1;
  // Knots: January anchors plus optional extra monthly knots; piecewise-linear in between.
  const knots = new Map<number, number>(def.anchors.map((v, i) => [i * 12, v]));
  for (const [d, v] of Object.entries(def.extra ?? {})) knots.set(idx(d), v);
  const ks = [...knots.keys()].sort((a, b) => a - b);
  const out: { date: string; value: number }[] = [];
  for (let i = 0; i < (YEARS.length - 1) * 12; i++) {
    const hi = ks.findIndex((k) => k >= i);
    const k1 = ks[hi], k0 = ks[Math.max(0, hi - 1)];
    const base = k1 === i || k1 === k0 ? knots.get(k1)! : knots.get(k0)! + ((knots.get(k1)! - knots.get(k0)!) * (i - k0)) / (k1 - k0);
    const noisy = base * (1 + (r() - 0.5) * 2 * def.noise);
    out.push({ date: `${YEARS[0] + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`, value: Math.round(noisy * 100) / 100 });
  }
  return out;
}

export const DATASETS = SERIES.map((d) => ({ id: d.id, name: d.name, unit: d.unit, aliases: d.aliases, points: monthly(d) }));

export function datasetCatalog() {
  return DATASETS.map(({ id, name, unit, points }) => ({ id, name, unit, start: points[0].date, end: points[points.length - 1].date }));
}

/** tool_2 match: script + time_range -> chart_data. Scores each dataset by alias hits in the script. */
export function matchDataset(script: Script, range: TimeRange, forceId?: string): Table & { matched: { id: string; score: number }[] } {
  const text = [script.title, ...script.sections.flatMap((s) => [s.heading, s.narration, ...s.data_entities, ...s.data_entities])].join(' ').toLowerCase();
  const scored = DATASETS.map((d) => ({
    id: d.id,
    score: d.aliases.reduce((acc, a) => acc + (text.match(new RegExp(`\\b${a.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&')}\\b`, 'g'))?.length ?? 0), 0),
  })).sort((a, b) => b.score - a.score);
  const chosen = DATASETS.find((d) => d.id === (forceId || scored[0].id))!;
  const rows = chosen.points
    .filter((p) => (!range.start || p.date >= range.start) && (!range.end || p.date <= range.end))
    .map((p) => ({ date: p.date, series: chosen.name, value: p.value }));
  return { columns: ['date', 'series', 'value'], rows, source: `${chosen.name} (${chosen.unit}) — bundled demo data`, matched: scored };
}
