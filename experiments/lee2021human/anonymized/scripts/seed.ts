// Generates the seed content: datasets, the labelled training corpus (r1 + r2), and example charts for process 2.
// Deterministic (seeded PRNG). Run with `npm run seed`.
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CorpusLabel, CorpusRow, Example, FieldMeta, Row, VegaLiteSpec } from '../shared/types';
import { DATA_DIR, saveDataset } from '../server/datasets';
import { executeSpec } from '../server/tools/execute';

let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
const r1 = (x: number) => Math.round(x * 10) / 10;

// ---- datasets ---------------------------------------------------------------------------------
const cars: Row[] = Array.from({ length: 300 }, (_, i) => {
  const origin = pick(['USA', 'Europe', 'Japan']);
  const cylinders = pick([4, 4, 4, 6, 6, 8]);
  const horsepower = Math.round(50 + cylinders * 15 + rand() * 60);
  return { name: `car ${i + 1}`, origin, cylinders, horsepower, mpg: r1(55 - horsepower * 0.17 + rand() * 8), year: 1970 + Math.floor(rand() * 13) };
});
const products = ['Ergonomic office chair', 'Standing desk converter', 'Noise-cancelling headphones', 'Mechanical keyboard', 'Ultrawide monitor 34in', 'Wireless trackball mouse', 'USB-C docking station', 'Laptop stand aluminium', 'Webcam 4K autofocus', 'Desk lamp with charger', 'Cable management tray', 'Footrest adjustable'];
const sales: Row[] = products.flatMap((product) => ['North', 'South', 'East', 'West'].map((region) => ({ product, region, revenue: Math.round(900 + rand() * 300) })));
const countryNames = ['Argentina', 'Australia', 'Austria', 'Bangladesh', 'Belgium', 'Bolivia', 'Brazil', 'Bulgaria', 'Cambodia', 'Cameroon', 'Canada', 'Chile', 'Colombia', 'Costa Rica', 'Croatia', 'Czech Republic', 'Denmark', 'Dominican Republic', 'Ecuador', 'Egypt', 'Estonia', 'Ethiopia', 'Finland', 'France', 'Germany', 'Ghana', 'Greece', 'Guatemala', 'Hungary', 'Iceland', 'India', 'Indonesia', 'Ireland', 'Italy', 'Japan', 'Kenya', 'Latvia', 'Lithuania', 'Malaysia', 'Mexico', 'Morocco', 'Netherlands', 'New Zealand', 'Nigeria', 'Norway', 'Pakistan', 'Peru', 'Philippines', 'Poland', 'Portugal', 'Romania', 'Senegal', 'South Africa', 'Spain', 'Sweden', 'Switzerland', 'Thailand', 'United Kingdom', 'United States of America', 'Vietnam'];
const countries: Row[] = countryNames.map((country) => ({ country, continent: pick(['Africa', 'Americas', 'Asia', 'Europe', 'Oceania']), population: Math.round(1 + rand() * 200), gdp_per_capita: Math.round(1000 + rand() * 60000) }));
const weather: Row[] = ['Amsterdam', 'Lisbon', 'Oslo'].flatMap((city, ci) => Array.from({ length: 52 }, (_, w) => ({ city, week: new Date(Date.UTC(2025, 0, 1 + w * 7)).toISOString().slice(0, 10), temperature: r1(10 + ci * 5 - ci * 2 * +(ci === 2) * 3 + 9 * Math.sin(((w - 13) / 52) * 2 * Math.PI) + rand() * 3) })));

const meta: Record<string, FieldMeta[]> = {
  cars: [
    { field: 'name', type: 'nominal', description: 'Car model' },
    { field: 'origin', type: 'nominal', description: 'Region of manufacture' },
    { field: 'cylinders', type: 'ordinal', description: 'Number of cylinders' },
    { field: 'horsepower', type: 'quantitative', description: 'Engine power (hp)' },
    { field: 'mpg', type: 'quantitative', description: 'Fuel efficiency (miles per gallon)' },
    { field: 'year', type: 'ordinal', description: 'Model year' },
  ],
  sales: [
    { field: 'product', type: 'nominal', description: 'Product name' },
    { field: 'region', type: 'nominal', description: 'Sales region' },
    { field: 'revenue', type: 'quantitative', description: 'Revenue in k€' },
  ],
  countries: [
    { field: 'country', type: 'nominal', description: 'Country name' },
    { field: 'continent', type: 'nominal', description: '' },
    { field: 'population', type: 'quantitative', description: 'Population (millions)' },
    { field: 'gdp_per_capita', type: 'quantitative', description: '' },
  ],
  weather: [
    { field: 'city', type: 'nominal', description: 'City' },
    { field: 'week', type: 'temporal', description: 'Week start date' },
    { field: 'temperature', type: 'quantitative', description: 'Mean temperature (°C)' },
  ],
};
const datasets: Record<string, Row[]> = { cars, sales, countries, weather };

// ---- spec templates ---------------------------------------------------------------------------
type Tpl = { ds: string; spec: VegaLiteSpec };
const tpls: Tpl[] = [
  { ds: 'cars', spec: { title: 'Power vs. efficiency', mark: 'point', encoding: { x: { field: 'horsepower', type: 'quantitative', title: 'Horsepower' }, y: { field: 'mpg', type: 'quantitative', title: 'MPG' }, color: { field: 'origin', type: 'nominal' } } } },
  { ds: 'cars', spec: { mark: 'point', encoding: { x: { field: 'horsepower', type: 'quantitative' }, y: { field: 'mpg', type: 'quantitative' }, color: { field: 'name', type: 'nominal' } } } },
  { ds: 'cars', spec: { mark: 'point', encoding: { x: { field: 'horsepower', type: 'quantitative' }, y: { field: 'mpg', type: 'quantitative' }, color: { field: 'year', type: 'quantitative', scale: { scheme: 'rainbow' } } }, width: 120, height: 120 } },
  { ds: 'cars', spec: { title: 'Cars per origin', mark: 'bar', encoding: { x: { field: 'origin', type: 'nominal', title: 'Origin' }, y: { aggregate: 'count', type: 'quantitative', title: 'Cars' } } } },
  { ds: 'cars', spec: { mark: 'line', encoding: { x: { field: 'origin', type: 'nominal' }, y: { aggregate: 'mean', field: 'mpg', type: 'quantitative' } } } },
  { ds: 'cars', spec: { title: 'MPG by year', mark: 'line', encoding: { x: { field: 'year', type: 'ordinal', title: 'Year' }, y: { aggregate: 'mean', field: 'mpg', type: 'quantitative', title: 'Mean MPG' }, color: { field: 'origin', type: 'nominal' } } } },
  { ds: 'sales', spec: { title: 'Revenue by product', mark: 'bar', encoding: { y: { field: 'product', type: 'nominal', title: 'Product', sort: '-x' }, x: { aggregate: 'sum', field: 'revenue', type: 'quantitative', title: 'Revenue (k€)' } } } },
  { ds: 'sales', spec: { mark: 'bar', encoding: { x: { field: 'product', type: 'nominal' }, y: { aggregate: 'sum', field: 'revenue', type: 'quantitative', scale: { zero: false } } } } },
  { ds: 'sales', spec: { mark: 'arc', encoding: { theta: { aggregate: 'sum', field: 'revenue', type: 'quantitative' }, color: { field: 'product', type: 'nominal' } } } },
  { ds: 'sales', spec: { title: 'Revenue share by region', mark: 'arc', encoding: { theta: { aggregate: 'sum', field: 'revenue', type: 'quantitative' }, color: { field: 'region', type: 'nominal' } } } },
  { ds: 'sales', spec: { title: 'Revenue by region', mark: 'bar', encoding: { x: { field: 'region', type: 'nominal', title: 'Region' }, y: { aggregate: 'sum', field: 'revenue', type: 'quantitative', title: 'Revenue (k€)' } } } },
  { ds: 'countries', spec: { mark: 'line', encoding: { x: { field: 'country', type: 'nominal' }, y: { field: 'population', type: 'quantitative' } } } },
  { ds: 'countries', spec: { title: 'Population by country', mark: 'bar', encoding: { y: { field: 'country', type: 'nominal', sort: '-x', title: 'Country' }, x: { field: 'population', type: 'quantitative', title: 'Population (M)' } }, height: 700 } },
  { ds: 'countries', spec: { mark: 'bar', encoding: { x: { field: 'country', type: 'nominal' }, y: { field: 'gdp_per_capita', type: 'quantitative' } }, width: 900, height: 120 } },
  { ds: 'countries', spec: { title: 'Wealth vs. size', mark: 'point', encoding: { x: { field: 'population', type: 'quantitative', title: 'Population (M)', scale: { type: 'log' } }, y: { field: 'gdp_per_capita', type: 'quantitative', title: 'GDP per capita ($)' }, color: { field: 'continent', type: 'nominal' } } } },
  { ds: 'weather', spec: { title: 'Weekly temperature', mark: 'line', encoding: { x: { field: 'week', type: 'temporal', title: 'Week' }, y: { field: 'temperature', type: 'quantitative', title: 'Temperature (°C)' }, color: { field: 'city', type: 'nominal' } } } },
  { ds: 'weather', spec: { mark: 'area', encoding: { x: { field: 'week', type: 'temporal' }, y: { field: 'temperature', type: 'quantitative', scale: { domain: [5, 30] } }, color: { field: 'city', type: 'nominal' } } } },
  { ds: 'weather', spec: { mark: 'point', encoding: { x: { field: 'week', type: 'temporal' }, y: { field: 'temperature', type: 'quantitative' }, color: { field: 'temperature', type: 'quantitative', scale: { scheme: 'turbo' } } }, width: 600, height: 80 } },
  { ds: 'weather', spec: { title: 'Temperature heat strip', mark: 'rect', encoding: { x: { field: 'week', type: 'ordinal', timeUnit: 'month', title: 'Month' }, y: { field: 'city', type: 'nominal', title: 'City' }, color: { aggregate: 'mean', field: 'temperature', type: 'quantitative', scale: { scheme: 'viridis' } } } } },
];

async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  for (const [name, rows] of Object.entries(datasets)) await saveDataset(name, rows);

  // r1 + r2: two variants per template (as-is, and a perturbed copy), labelled by the deterministic
  // execution metrics plus noise — a stand-in for crowd-sourced quality ratings.
  const corpus: CorpusRow[] = [];
  const labels: CorpusLabel[] = [];
  let n = 0;
  for (const t of tpls) {
    for (const variant of [0, 1]) {
      const spec: VegaLiteSpec = structuredClone(t.spec);
      if (variant === 1) {
        if (spec.title) delete spec.title; else spec.title = 'Chart';
        spec.width = pick([150, 300, 500]);
      }
      const rows = datasets[t.ds];
      const withUrl = { ...spec, data: { url: `datasets/${t.ds}.json` } };
      const { scores } = await executeSpec(withUrl);
      const id = `c${String(++n).padStart(2, '0')}`;
      corpus.push({ id, spec: { ...spec, data: { values: rows.slice(0, 120) } }, fieldMeta: meta[t.ds] });
      labels.push({ id, quality: Math.max(0, Math.min(1, r1((scores.overall - 0.6) / 0.4 + (rand() - 0.5) * 0.2))) });
    }
  }
  await fs.writeFile(path.join(DATA_DIR, 'corpus.json'), JSON.stringify(corpus));
  await fs.writeFile(path.join(DATA_DIR, 'labels.json'), JSON.stringify(labels, null, 1));

  const examples: Example[] = [
    { name: 'Truncated bar chart (sales)', spec: { data: { url: 'datasets/sales.json' }, mark: 'bar', encoding: { x: { field: 'product', type: 'nominal' }, y: { aggregate: 'sum', field: 'revenue', type: 'quantitative', scale: { zero: false } } } }, data: sales, fieldMeta: meta.sales },
    { name: 'Rainbow scatter (cars)', spec: { data: { url: 'datasets/cars.json' }, mark: 'point', width: 160, height: 160, encoding: { x: { field: 'horsepower', type: 'quantitative' }, y: { field: 'mpg', type: 'quantitative' }, color: { field: 'year', type: 'quantitative', scale: { scheme: 'rainbow' } } } }, data: cars, fieldMeta: meta.cars },
    { name: 'Line over 60 countries', spec: { data: { url: 'datasets/countries.json' }, mark: 'line', encoding: { x: { field: 'country', type: 'nominal' }, y: { field: 'population', type: 'quantitative' } } }, data: countries, fieldMeta: meta.countries },
    { name: 'Pie with 12 slices (sales)', spec: { data: { url: 'datasets/sales.json' }, mark: 'arc', encoding: { theta: { aggregate: 'sum', field: 'revenue', type: 'quantitative' }, color: { field: 'product', type: 'nominal' } } }, data: sales, fieldMeta: meta.sales },
    { name: 'Weekly temperature (good)', spec: { data: { url: 'datasets/weather.json' }, title: 'Weekly temperature', mark: 'line', encoding: { x: { field: 'week', type: 'temporal', title: 'Week' }, y: { field: 'temperature', type: 'quantitative', title: 'Temperature (°C)' }, color: { field: 'city', type: 'nominal' } } }, data: weather, fieldMeta: meta.weather },
  ];
  await fs.writeFile(path.join(DATA_DIR, 'examples.json'), JSON.stringify(examples));
  console.log(`corpus: ${corpus.length} rows; examples: ${examples.length}`);
}
main();
