import type { ChartSpec, Row } from '../types';

// Bundled sample charts (chart_spec_1 starting points). Data is synthetic but deterministic.

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const revenue: Row[] = [42, 38, 51, 57, 63, 71, 88, 84, 66, 59, 73, 97].map((v, i) => ({
  month: MONTHS[i],
  revenue: v,
}));

const visitors: Row[] = (() => {
  const r = rng(7);
  const rows: Row[] = [];
  let v = 1200;
  for (let w = 1; w <= 36; w++) {
    v += (w < 14 ? 60 : w < 22 ? -90 : 140) + (r() - 0.5) * 220;
    if (w === 27) v += 900; // a spike
    if (w === 28) v -= 850;
    rows.push({ week: w, visitors: Math.round(v) });
  }
  return rows;
})();

const temperature: Row[] = (() => {
  const cities: [string, number, number][] = [
    ['Lisbon', 15, 8],
    ['Oslo', 5, 18],
    ['Singapore', 27.5, 1.2],
  ];
  const rows: Row[] = [];
  for (const [city, mean, amp] of cities) {
    MONTHS.forEach((m, i) => {
      const t = mean + amp * Math.sin(((i - 3.2) / 12) * 2 * Math.PI);
      rows.push({ month: m, city, temperature: Math.round(t * 10) / 10 });
    });
  }
  return rows;
})();

const cars: Row[] = (() => {
  const r = rng(42);
  const rows: Row[] = [];
  const origins: [string, number, number][] = [
    ['Europe', 95, 30],
    ['Japan', 85, 25],
    ['USA', 150, 50],
  ];
  let id = 0;
  for (const [origin, hpMean, hpSpread] of origins) {
    for (let i = 0; i < 22; i++) {
      const hp = Math.round(hpMean + (r() - 0.5) * 2 * hpSpread);
      const mpg = Math.round((48 - hp * 0.17 + (r() - 0.5) * 7) * 10) / 10;
      rows.push({ car: `${origin.slice(0, 2).toUpperCase()}-${++id}`, origin, horsepower: hp, mpg });
    }
  }
  return rows;
})();

export const SAMPLE_CHARTS: ChartSpec[] = [
  {
    id: 'revenue',
    title: 'Monthly revenue 2025 (k€)',
    mark: 'bar',
    data: revenue,
    x: { field: 'month', type: 'nominal', title: 'Month' },
    y: { field: 'revenue', type: 'quantitative', title: 'Revenue (k€)' },
  },
  {
    id: 'visitors',
    title: 'Weekly website visitors',
    mark: 'line',
    data: visitors,
    x: { field: 'week', type: 'temporal', title: 'Week' },
    y: { field: 'visitors', type: 'quantitative', title: 'Visitors' },
  },
  {
    id: 'temperature',
    title: 'Average monthly temperature by city (°C)',
    mark: 'line',
    data: temperature,
    x: { field: 'month', type: 'nominal', title: 'Month' },
    y: { field: 'temperature', type: 'quantitative', title: 'Temperature (°C)' },
    color: { field: 'city' },
  },
  {
    id: 'cars',
    title: 'Horsepower vs fuel economy',
    mark: 'point',
    data: cars,
    x: { field: 'horsepower', type: 'quantitative', title: 'Horsepower' },
    y: { field: 'mpg', type: 'quantitative', title: 'Miles per gallon' },
    color: { field: 'origin' },
  },
];
