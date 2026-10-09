// Bundled example r2 records (chart spec + data) and a CSV loader.
import type { ChartSpec, Row } from '../../shared/types';

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}
const monthIso = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, '0')}-01`;

function temperatures(): ChartSpec {
  const r = rng(7);
  const cities = [
    { name: 'Lisbon', base: 17.5, amp: 5.5 },
    { name: 'Oslo', base: 6.5, amp: 9.5 },
    { name: 'Chicago', base: 10.5, amp: 13 },
  ];
  const rows: Row[] = [];
  for (const c of cities) {
    for (let y = 2019; y <= 2023; y++) {
      for (let m = 0; m < 12; m++) {
        let t = c.base + c.amp * Math.sin(((m - 3.5) / 12) * 2 * Math.PI) + (y - 2019) * 0.12 + (r() - 0.5) * 2.2;
        if (c.name === 'Chicago' && y === 2021 && m === 1) t -= 9; // a cold snap
        if (c.name === 'Lisbon' && y === 2022 && m === 6) t += 4; // a heat wave
        rows.push({ month: monthIso(y, m), city: c.name, temperature: Math.round(t * 10) / 10 });
      }
    }
  }
  return { title: 'Monthly mean temperature (°C)', xField: 'month', yField: 'temperature', seriesField: 'city', xType: 'temporal', rows };
}

function shares(): ChartSpec {
  const r = rng(42);
  const cos = [
    { name: 'Northwind', p: 100, drift: 0.006, vol: 0.03 },
    { name: 'Contoso', p: 80, drift: 0.002, vol: 0.05 },
    { name: 'Fabrikam', p: 60, drift: 0.009, vol: 0.04 },
  ];
  const rows: Row[] = [];
  for (const c of cos) {
    let p = c.p;
    for (let w = 0; w < 104; w++) {
      const d = new Date(Date.UTC(2023, 0, 2 + w * 7));
      let shock = 0;
      if (c.name === 'Contoso' && w === 40) shock = -0.25;
      if (c.name === 'Fabrikam' && w >= 70 && w < 78) shock = 0.04;
      p = p * (1 + c.drift + (r() - 0.5) * 2 * c.vol + shock);
      rows.push({ week: d.toISOString().slice(0, 10), company: c.name, price: Math.round(p * 100) / 100 });
    }
  }
  return { title: 'Weekly share price (USD)', xField: 'week', yField: 'price', seriesField: 'company', xType: 'temporal', rows };
}

function visits(): ChartSpec {
  const r = rng(3);
  const rows: Row[] = [];
  for (let i = 0; i < 120; i++) {
    const d = new Date(Date.UTC(2024, 0, 1 + i));
    const weekday = d.getUTCDay();
    let v = 1200 + i * 6 + (weekday === 0 || weekday === 6 ? -350 : 0) + (r() - 0.5) * 200;
    if (i === 64) v += 2600; // launch day
    if (i > 64 && i < 72) v += 900 - (i - 64) * 110;
    rows.push({ day: d.toISOString().slice(0, 10), visits: Math.round(v) });
  }
  return { title: 'Daily website visits', xField: 'day', yField: 'visits', seriesField: null, xType: 'temporal', rows };
}

export const DATASETS: { key: string; make: () => ChartSpec }[] = [
  { key: 'Temperatures', make: temperatures },
  { key: 'Share prices', make: shares },
  { key: 'Website visits', make: visits },
];

/** Minimal CSV parser (comma separated, double-quoted fields allowed). */
export function parseCsv(text: string): { columns: string[]; rows: Row[] } {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim().length > 0);
  const split = (line: string) => {
    const out: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const columns = split(lines[0]);
  const rows = lines.slice(1).map((l) => {
    const cells = split(l);
    const row: Row = {};
    columns.forEach((c, i) => {
      const v = cells[i] ?? '';
      row[c] = v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v;
    });
    return row;
  });
  return { columns, rows };
}
