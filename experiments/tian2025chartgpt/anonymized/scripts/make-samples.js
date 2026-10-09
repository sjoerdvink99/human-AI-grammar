// Generates the synthetic sample tables (r1 candidates) in data/samples/. Deterministic.
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve('data/samples');
fs.mkdirSync(out, { recursive: true });

let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rand() * a.length)];
const round = (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d;

function write(name, rows) {
  const cols = Object.keys(rows[0]);
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v);
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
  fs.writeFileSync(path.join(out, name), csv + '\n');
}

// Sales
const regions = ['North', 'South', 'East', 'West'];
const products = { Laptop: 'Electronics', Phone: 'Electronics', Desk: 'Furniture', Chair: 'Furniture', Pen: 'Office', Paper: 'Office' };
const price = { Laptop: 950, Phone: 620, Desk: 300, Chair: 140, Pen: 3, Paper: 8 };
const sales = [];
for (let m = 0; m < 24; m++) {
  const d = new Date(Date.UTC(2023, m, 1)).toISOString().slice(0, 10);
  for (const region of regions) {
    for (const p of Object.keys(products)) {
      if (rand() < 0.35) continue;
      const units = Math.max(1, Math.round((p === 'Pen' || p === 'Paper' ? 120 : 15) * (0.5 + rand()) * (1 + m / 40)));
      sales.push({ date: d, region, product: p, category: products[p], units, revenue: round(units * price[p] * (0.9 + rand() * 0.2), 2) });
    }
  }
}
write('sales.csv', sales);

// Weather
const cities = [
  ['Amsterdam', 'Netherlands', 10, 7], ['Madrid', 'Spain', 15, 9], ['Oslo', 'Norway', 6, 10],
  ['Cairo', 'Egypt', 22, 7], ['Singapore', 'Singapore', 28, 1], ['Toronto', 'Canada', 8, 13],
];
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const weather = [];
for (const [city, country, mean, amp] of cities) {
  months.forEach((month, i) => {
    const t = mean - amp * Math.cos((i / 12) * 2 * Math.PI) + (rand() - 0.5) * 2;
    weather.push({ city, country, month, month_num: i + 1, avg_temp: round(t, 1), precipitation_mm: round(20 + rand() * (city === 'Cairo' ? 10 : 90), 1), sunshine_hours: round(60 + rand() * 200 + (t > 15 ? 80 : 0)) });
  });
}
write('weather.csv', weather);

// Movies
const genres = ['Action', 'Comedy', 'Drama', 'Horror', 'Animation', 'Sci-Fi'];
const words = ['Night', 'River', 'Star', 'Last', 'Echo', 'Iron', 'Silent', 'Golden', 'Lost', 'City', 'Dream', 'Storm'];
const movies = [];
for (let i = 0; i < 150; i++) {
  const genre = pick(genres);
  const budget = round((genre === 'Action' || genre === 'Sci-Fi' ? 80 : genre === 'Animation' ? 60 : 20) * (0.3 + rand() * 1.4), 1);
  movies.push({
    title: `${pick(words)} ${pick(words)} ${i + 1}`, genre, year: 2000 + Math.floor(rand() * 24),
    budget_musd: budget, gross_musd: round(budget * (0.4 + rand() * 3.5), 1),
    rating: round(4 + rand() * 4.8, 1), runtime_min: Math.round(85 + rand() * 70),
  });
}
write('movies.csv', movies);
console.log('wrote', sales.length, weather.length, movies.length, 'rows');
