import { csvParse, autoType } from 'd3-dsv';
import type { Dataset, FieldType, Row } from '../types';

const renewables = `country,share,region
Iceland,85.2,Europe
Norway,71.6,Europe
Sweden,60.1,Europe
Brazil,45.8,Americas
Finland,44.6,Europe
Denmark,41.3,Europe
Austria,36.4,Europe
Portugal,34.0,Europe
Canada,30.4,Americas
New Zealand,30.1,Oceania
Chile,26.9,Americas
Spain,22.1,Europe
Germany,19.2,Europe
India,17.8,Asia
Italy,19.0,Europe
France,15.7,Europe
China,15.5,Asia
Australia,12.4,Oceania
United States,11.9,Americas
Japan,11.4,Asia
`;

function monthly(): string {
  const regions = { North: 120, South: 90, East: 70, West: 105 } as Record<string, number>;
  const lines = ['month,region,revenue'];
  for (let m = 0; m < 24; m++) {
    const date = new Date(Date.UTC(2023, m, 1)).toISOString().slice(0, 10);
    for (const [r, base] of Object.entries(regions)) {
      const season = Math.sin((m / 12) * Math.PI * 2 + base) * 12;
      const trend = m * (r === 'East' ? 2.6 : 1.1);
      const v = Math.round(base + season + trend + ((m * 7 + base) % 9));
      lines.push(`${date},${r},${v}`);
    }
  }
  return lines.join('\n');
}

const cities = `city,population,area,continent
Tokyo,37.4,2194,Asia
Delhi,31.0,1484,Asia
Shanghai,27.1,6341,Asia
São Paulo,22.0,1521,Americas
Mexico City,21.8,1485,Americas
Cairo,21.3,3085,Africa
Mumbai,20.7,603,Asia
Beijing,20.5,16411,Asia
Dhaka,21.0,306,Asia
Osaka,19.1,225,Asia
New York,18.8,783,Americas
Karachi,16.5,3780,Asia
Buenos Aires,15.2,203,Americas
Istanbul,15.4,5343,Europe
Lagos,14.9,1171,Africa
Manila,14.0,619,Asia
Rio de Janeiro,13.5,1200,Americas
Kinshasa,14.3,9965,Africa
Moscow,12.6,2511,Europe
Paris,11.0,105,Europe
`;

export function inferType(values: unknown[]): FieldType {
  const vs = values.filter((v) => v !== null && v !== undefined && v !== '');
  if (vs.length && vs.every((v) => v instanceof Date)) return 'temporal';
  if (vs.length && vs.every((v) => typeof v === 'number')) return 'quantitative';
  return 'nominal';
}

/** Parse CSV text into a Dataset (tool: parsing). Dates are kept as ISO strings for Vega-Lite. */
export function parseCsv(name: string, text: string): Dataset {
  const parsed = csvParse(text, autoType) as unknown as Row[] & { columns: string[] };
  const cols = parsed.columns as unknown as string[];
  const columns = cols.map((c) => ({ name: c, type: inferType(parsed.map((r) => r[c])) }));
  const rows = parsed.map((r) => {
    const o: Row = {};
    for (const c of cols) {
      const v = r[c];
      o[c] = v instanceof Date ? v.toISOString().slice(0, 10) : v;
    }
    return o;
  });
  return { name, columns, rows };
}

export const SAMPLE_DATASETS: Dataset[] = [
  parseCsv('Renewable energy share (%)', renewables),
  parseCsv('Monthly revenue by region', monthly()),
  parseCsv('Largest cities', cities),
];
