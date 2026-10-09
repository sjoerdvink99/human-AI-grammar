// Generates the bundled sample charts (r1) and datasets (r2) in public/samples.
// The SVG structure mimics what hand-written D3 code typically emits (margin
// group, axis groups with tick groups, a background rect), so that the
// extractor has to deal with realistic, "foreign" markup.
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'samples');
mkdirSync(out, { recursive: true });

const r = (v) => Math.round(v * 100) / 100;
const csv = (rows) => {
  const cols = Object.keys(rows[0]);
  return [cols.join(','), ...rows.map((d) => cols.map((c) => d[c]).join(','))].join('\n') + '\n';
};
const linear = (d0, d1, r0, r1) => (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);

function frame(W, H, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="sans-serif" font-size="10">
  <rect class="background" width="${W}" height="${H}" fill="#ffffff"/>
${body}
</svg>
`;
}
function axisX(ticks, y, width) {
  return `    <g class="axis axis--x" transform="translate(0,${y})">
      <path class="domain" d="M0,0H${width}" stroke="#000"/>
${ticks.map(([pos, label]) => `      <g class="tick" transform="translate(${r(pos)},0)"><line y2="6" stroke="#000"/><text y="9" dy="0.71em" text-anchor="middle">${label}</text></g>`).join('\n')}
    </g>`;
}
function axisY(ticks, height) {
  return `    <g class="axis axis--y">
      <path class="domain" d="M0,0V${height}" stroke="#000"/>
${ticks.map(([pos, label]) => `      <g class="tick" transform="translate(0,${r(pos)})"><line x2="-6" stroke="#000"/><text x="-9" dy="0.32em" text-anchor="end">${label}</text></g>`).join('\n')}
    </g>`;
}

// ---- Bar chart --------------------------------------------------------------
{
  const data = [
    { fruit: 'Apples', sales: 92 }, { fruit: 'Bananas', sales: 64 }, { fruit: 'Cherries', sales: 38 },
    { fruit: 'Dates', sales: 21 }, { fruit: 'Figs', sales: 47 }, { fruit: 'Grapes', sales: 78 },
  ];
  const W = 520, H = 320, m = { t: 20, r: 20, b: 40, l: 50 };
  const w = W - m.l - m.r, h = H - m.t - m.b;
  const n = data.length, pad = 0.2;
  const step = w / (n - pad + 2 * pad);
  const bw = step * (1 - pad);
  const bx = (i) => step * pad + i * step;
  const y = linear(0, 100, h, 0);
  const bars = data.map((d, i) => `    <rect class="bar" x="${r(bx(i))}" y="${r(y(d.sales))}" width="${r(bw)}" height="${r(h - y(d.sales))}" fill="steelblue"/>`).join('\n');
  const body = `  <g transform="translate(${m.l},${m.t})">
${axisX(data.map((d, i) => [bx(i) + bw / 2, d.fruit]), h, w)}
${axisY([0, 20, 40, 60, 80, 100].map((t) => [y(t), t]), h)}
    <g class="bars">
${bars}
    </g>
  </g>`;
  writeFileSync(join(out, 'fruit-sales.svg'), frame(W, H, body));
  writeFileSync(join(out, 'fruit-sales.csv'), csv(data));
}

// ---- Scatter plot -----------------------------------------------------------
{
  const data = [
    ['Ford Pinto', 75, 26, 'USA', 2310], ['Chevy Impala', 165, 14, 'USA', 4274], ['AMC Hornet', 97, 19, 'USA', 2774],
    ['Plymouth Fury', 150, 15, 'USA', 3892], ['Dodge Dart', 140, 17, 'USA', 3449], ['VW Rabbit', 70, 29, 'Europe', 1937],
    ['Volvo 245', 102, 20, 'Europe', 3150], ['Peugeot 504', 88, 24, 'Europe', 2950], ['Fiat 128', 49, 31, 'Europe', 1867],
    ['Audi 100', 91, 23, 'Europe', 2582], ['Toyota Corolla', 65, 32, 'Japan', 1985], ['Datsun 510', 88, 27, 'Japan', 2130],
    ['Honda Civic', 53, 33, 'Japan', 1795], ['Mazda RX-4', 110, 21, 'Japan', 2720], ['Subaru DL', 67, 30, 'Japan', 2065],
  ].map(([name, horsepower, mpg, origin, weight]) => ({ name, horsepower, mpg, origin, weight }));
  const W = 520, H = 360, m = { t: 20, r: 20, b: 40, l: 50 };
  const w = W - m.l - m.r, h = H - m.t - m.b;
  const x = linear(40, 180, 0, w), y = linear(10, 35, h, 0);
  const colors = { USA: '#4e79a7', Europe: '#f28e2b', Japan: '#59a14f' };
  const rad = (v) => 3 + ((Math.sqrt(v) - Math.sqrt(1795)) / (Math.sqrt(4274) - Math.sqrt(1795))) * 7;
  const dots = data.map((d) => `    <circle class="dot" cx="${r(x(d.horsepower))}" cy="${r(y(d.mpg))}" r="${r(rad(d.weight))}" fill="${colors[d.origin]}" fill-opacity="0.8"/>`).join('\n');
  const body = `  <g transform="translate(${m.l},${m.t})">
${axisX([40, 60, 80, 100, 120, 140, 160, 180].map((t) => [x(t), t]), h, w)}
${axisY([10, 15, 20, 25, 30, 35].map((t) => [y(t), t]), h)}
    <g class="dots">
${dots}
    </g>
  </g>`;
  writeFileSync(join(out, 'cars.svg'), frame(W, H, body));
  writeFileSync(join(out, 'cars.csv'), csv(data));
}

// ---- Line chart -------------------------------------------------------------
{
  const temps = [3.1, 3.8, 7.0, 10.4, 14.2, 17.0, 19.3, 19.0, 15.8, 11.6, 7.1, 4.2];
  const data = temps.map((t, i) => ({ month: `2024-${String(i + 1).padStart(2, '0')}-01`, temperature: t }));
  const W = 520, H = 300, m = { t: 20, r: 20, b: 40, l: 50 };
  const w = W - m.l - m.r, h = H - m.t - m.b;
  const t0 = Date.parse('2024-01-01'), t1 = Date.parse('2024-12-01');
  const x = linear(t0, t1, 0, w), y = linear(0, 20, h, 0);
  const pts = data.map((d) => `${r(x(Date.parse(d.month)))},${r(y(d.temperature))}`);
  const months = ['Jan', 'Mar', 'May', 'Jul', 'Sep', 'Nov'];
  const body = `  <g transform="translate(${m.l},${m.t})">
${axisX(months.map((lab, i) => [x(Date.parse(`2024-${String(i * 2 + 1).padStart(2, '0')}-01`)), lab]), h, w)}
${axisY([0, 5, 10, 15, 20].map((t) => [y(t), t]), h)}
    <path class="line" d="M${pts.join('L')}" fill="none" stroke="#e15759" stroke-width="2"/>
  </g>`;
  writeFileSync(join(out, 'temperature.svg'), frame(W, H, body));
  writeFileSync(join(out, 'temperature.csv'), csv(data));
}

// ---- Horizontal bar chart ---------------------------------------------------
{
  const data = [
    { language: 'Python', share: 29.9 }, { language: 'JavaScript', share: 19.1 }, { language: 'Java', share: 15.6 },
    { language: 'C#', share: 7.1 }, { language: 'Go', share: 4.3 },
  ];
  const W = 520, H = 260, m = { t: 20, r: 30, b: 40, l: 90 };
  const w = W - m.l - m.r, h = H - m.t - m.b;
  const n = data.length, pad = 0.25;
  const step = h / (n - pad + 2 * pad);
  const bh = step * (1 - pad);
  const by = (i) => step * pad + i * step;
  const x = linear(0, 30, 0, w);
  const colors = ['#76b7b2', '#76b7b2', '#76b7b2', '#76b7b2', '#76b7b2'];
  const bars = data.map((d, i) => `    <rect x="0" y="${r(by(i))}" width="${r(x(d.share))}" height="${r(bh)}" fill="${colors[i]}"/>`).join('\n');
  const body = `  <g transform="translate(${m.l},${m.t})">
${axisX([0, 5, 10, 15, 20, 25, 30].map((t) => [x(t), t]), h, w)}
${axisY(data.map((d, i) => [by(i) + bh / 2, d.language]), h)}
    <g class="bars">
${bars}
    </g>
  </g>`;
  writeFileSync(join(out, 'languages.svg'), frame(W, H, body));
  writeFileSync(join(out, 'languages.csv'), csv(data));
}

writeFileSync(join(out, 'index.json'), JSON.stringify([
  { id: 'fruit-sales', title: 'Bar chart — fruit sales', hints: [{ channel: 'x', field: 'fruit' }, { channel: 'y', field: 'sales' }] },
  { id: 'cars', title: 'Scatter plot — cars', hints: [{ channel: 'x', field: 'horsepower' }, { channel: 'y', field: 'mpg' }, { channel: 'color', field: 'origin' }, { channel: 'size', field: 'weight' }] },
  { id: 'temperature', title: 'Line chart — monthly temperature', hints: [{ channel: 'x', field: 'month' }, { channel: 'y', field: 'temperature' }] },
  { id: 'languages', title: 'Horizontal bars — language share', hints: [{ channel: 'y', field: 'language' }, { channel: 'x', field: 'share' }] },
], null, 2) + '\n');
console.log('samples written to', out);
