// Generates the bundled sample tables deterministically (seeded PRNG).
import { writeFileSync } from 'node:fs';

let s = 42;
const rand = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T>(a: T[]) => a[Math.floor(rand() * a.length)];
const round = (v: number, d = 0) => Math.round(v * 10 ** d) / 10 ** d;
const pad = (n: number) => String(n).padStart(2, '0');
const csv = (cols: string[], rows: Record<string, unknown>[]) =>
  [cols.join(','), ...rows.map((r) => cols.map((c) => r[c]).join(','))].join('\n') + '\n';

// sales
const products: Record<string, number> = { Laptop: 1100, Phone: 750, Tablet: 420, Monitor: 260, Headphones: 120 };
const sales = [];
for (let i = 0; i < 400; i++) {
  const y = rand() < 0.5 ? 2023 : 2024;
  const m = 1 + Math.floor(rand() * 12);
  const d = 1 + Math.floor(rand() * 28);
  const product = pick(Object.keys(products));
  const units = 1 + Math.floor(rand() * 20);
  sales.push({
    order_date: `${y}-${pad(m)}-${pad(d)}`,
    region: pick(['North', 'South', 'East', 'West']),
    product,
    channel: rand() < 0.6 ? 'Online' : 'Retail',
    units,
    revenue: round(units * products[product] * (0.85 + rand() * 0.3), 2),
  });
}
sales.sort((a, b) => a.order_date.localeCompare(b.order_date));
writeFileSync('data/seed/tables/sales.csv', csv(Object.keys(sales[0]), sales));

// employees
const depts: Record<string, number> = { Engineering: 120000, Sales: 80000, Marketing: 85000, HR: 70000, Finance: 95000, Support: 60000 };
const emps = [];
for (let i = 0; i < 200; i++) {
  const department = pick(Object.keys(depts));
  const years = Math.floor(rand() * 20);
  const hy = 2024 - years;
  emps.push({
    department,
    gender: rand() < 0.5 ? 'Female' : 'Male',
    age: 22 + years + Math.floor(rand() * 15),
    salary: Math.round(depts[department] * (0.7 + years * 0.03 + rand() * 0.3)),
    years_at_company: years,
    hire_date: `${hy}-${pad(1 + Math.floor(rand() * 12))}-01`,
    performance_score: 1 + Math.floor(rand() * 5),
  });
}
writeFileSync('data/seed/tables/employees.csv', csv(Object.keys(emps[0]), emps));

// weather (weekly, 2024)
const cities: Record<string, [number, number, number]> = { Seattle: [14, 9, 0.6], Phoenix: [31, 11, 0.1], Chicago: [14, 14, 0.35], Miami: [29, 4, 0.45] };
const weather = [];
for (let w = 0; w < 52; w++) {
  const date = new Date(Date.UTC(2024, 0, 1 + w * 7));
  const iso = date.toISOString().slice(0, 10);
  const season = -Math.cos(((w + 2) / 52) * 2 * Math.PI);
  for (const [city, [mean, amp, wet]] of Object.entries(cities)) {
    const tmax = round(mean + amp * season + (rand() - 0.5) * 6, 1);
    const precip = rand() < wet ? round(rand() * 25, 1) : 0;
    weather.push({
      date: iso,
      city,
      temp_max: tmax,
      temp_min: round(tmax - 6 - rand() * 5, 1),
      precipitation: precip,
      condition: precip > 0 ? (tmax < 2 ? 'snow' : 'rain') : rand() < 0.5 ? 'sun' : 'cloud',
    });
  }
}
writeFileSync('data/seed/tables/weather.csv', csv(Object.keys(weather[0]), weather));
console.log('wrote', sales.length, emps.length, weather.length);
