import type { ChartSettings, Data, Field, FieldType, Row } from '../types';

function rand(seed: number) {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function monthlySales(): Data {
  const r = rand(7);
  const regions = ['North', 'South', 'East', 'West'];
  const rows: Row[] = [];
  for (let m = 0; m < 24; m++) {
    const date = `${2023 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-01`;
    regions.forEach((region, i) => {
      rows.push({ month: date, region, sales: Math.round(80 + i * 25 + m * 3 + r() * 40) });
    });
  }
  return {
    name: 'Monthly sales by region',
    fields: [
      { name: 'month', type: 'temporal' },
      { name: 'region', type: 'nominal' },
      { name: 'sales', type: 'quantitative' },
    ],
    rows,
  };
}

function cityPopulation(): Data {
  const cities: [string, string, number][] = [
    ['Avalon Bay', 'Coastal', 4.2], ['Brightwater', 'Coastal', 3.1], ['Cedar Falls', 'Inland', 2.7],
    ['Dunmore', 'Inland', 2.2], ['Eastport', 'Coastal', 1.9], ['Fairhaven', 'Coastal', 1.7],
    ['Glenrock', 'Mountain', 1.5], ['Highmoor', 'Mountain', 1.3], ['Ironbridge', 'Inland', 1.2],
    ['Juniper Hill', 'Mountain', 1.0], ['Kingsford', 'Inland', 0.9], ['Lakeview', 'Inland', 0.85],
    ['Millbrook', 'Inland', 0.8], ['Northgate', 'Mountain', 0.7], ['Oakridge', 'Mountain', 0.62],
    ['Port Selene', 'Coastal', 0.55], ['Quarry End', 'Mountain', 0.4], ['Riverside', 'Inland', 0.38],
  ];
  return {
    name: 'City population (fictional)',
    fields: [
      { name: 'city', type: 'nominal' },
      { name: 'region', type: 'nominal' },
      { name: 'population_millions', type: 'quantitative' },
    ],
    rows: cities.map(([city, region, p]) => ({ city, region, population_millions: p })),
  };
}

export const SAMPLES: { data: Data; settings: ChartSettings }[] = [
  {
    data: cityPopulation(),
    settings: {
      mark: 'bar', x: 'city', y: 'population_millions', color: 'region', aggregate: 'none',
      title: 'Population of the eighteen largest cities in the fictional republic', width: 900, height: 420,
    },
  },
  {
    data: monthlySales(),
    settings: {
      mark: 'line', x: 'month', y: 'sales', color: 'region', aggregate: 'sum',
      title: 'Monthly sales by region, 2023–2024', width: 900, height: 420,
    },
  },
];

/** Tool step used by the data loader: CSV text → Data (tabular). */
export function parseCsv(name: string, text: string): Data {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim().length);
  const split = (line: string) => {
    const out: string[] = [];
    let cur = '';
    let q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const header = split(lines[0]);
  const raw = lines.slice(1).map(split);
  const fields: Field[] = header.map((h, i) => {
    const vals = raw.map((r) => r[i]).filter((v) => v !== undefined && v !== '');
    let type: FieldType = 'nominal';
    if (vals.length && vals.every((v) => !isNaN(Number(v)))) type = 'quantitative';
    else if (vals.length && vals.every((v) => /^\d{4}-\d{2}(-\d{2})?/.test(v) && !isNaN(Date.parse(v)))) type = 'temporal';
    return { name: h, type };
  });
  const rows = raw.map((r) => {
    const row: Row = {};
    fields.forEach((f, i) => {
      const v = r[i];
      row[f.name] = v === undefined || v === '' ? null : f.type === 'quantitative' ? Number(v) : v;
    });
    return row;
  });
  return { name, fields, rows };
}

export function defaultSettings(data: Data): ChartSettings {
  const q = data.fields.find((f) => f.type === 'quantitative');
  const x = data.fields.find((f) => f.type !== 'quantitative') ?? data.fields[0];
  const t = x.type === 'temporal';
  return {
    mark: t ? 'line' : 'bar', x: x.name, y: q?.name ?? data.fields[1]?.name ?? x.name, color: null,
    aggregate: 'none', title: data.name, width: 900, height: 420,
  };
}
