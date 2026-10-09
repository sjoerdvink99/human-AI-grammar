// Generates the bundled synthetic datasets (r2 sources, r4 metadata, r5 illustrations).
// Deterministic: re-running produces identical files.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'datasets');

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const round = (v, d = 0) => Math.round(v * 10 ** d) / 10 ** d;
const months = (y0, n) => Array.from({ length: n }, (_, i) => {
  const y = y0 + Math.floor(i / 12);
  return `${y}-${String((i % 12) + 1).padStart(2, '0')}`;
});

function toCsv(rows) {
  const cols = Object.keys(rows[0]);
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n') + '\n';
}

// Simple flat illustrations; <title> and <desc> carry the metadata tool_3 extracts (r13).
function illustration({ title, tags, color, accent, shape }) {
  const shapes = {
    cup: `<rect x="70" y="70" width="80" height="70" rx="10" fill="${color}"/><path d="M150 85 q30 0 30 25 q0 25 -30 25" fill="none" stroke="${color}" stroke-width="10"/><path d="M90 40 q10 -15 0 -25 M115 40 q10 -15 0 -25" stroke="${accent}" stroke-width="5" fill="none"/><rect x="55" y="140" width="110" height="10" rx="5" fill="${accent}"/>`,
    map: `<path d="M30 50 L90 30 L150 50 L210 30 L210 150 L150 170 L90 150 L30 170 Z" fill="${color}"/><path d="M90 30 L90 150 M150 50 L150 170" stroke="${accent}" stroke-width="4"/><circle cx="120" cy="95" r="14" fill="${accent}"/>`,
    growth: `<rect x="40" y="120" width="30" height="40" fill="${color}"/><rect x="85" y="95" width="30" height="65" fill="${color}"/><rect x="130" y="70" width="30" height="90" fill="${color}"/><rect x="175" y="40" width="30" height="120" fill="${color}"/><path d="M40 100 L100 70 L140 50 L200 20" stroke="${accent}" stroke-width="6" fill="none"/>`,
    bag: `<rect x="60" y="60" width="120" height="100" rx="8" fill="${color}"/><path d="M90 60 q30 -50 60 0" stroke="${accent}" stroke-width="8" fill="none"/><text x="120" y="125" font-size="36" text-anchor="middle" fill="${accent}" font-family="sans-serif">$</text>`,
    laptop: `<rect x="55" y="40" width="130" height="85" rx="6" fill="${color}"/><rect x="65" y="50" width="110" height="65" fill="${accent}"/><rect x="35" y="125" width="170" height="14" rx="5" fill="${color}"/>`,
    city: `<rect x="30" y="80" width="40" height="90" fill="${color}"/><rect x="80" y="40" width="45" height="130" fill="${color}"/><rect x="135" y="70" width="35" height="100" fill="${color}"/><rect x="180" y="100" width="30" height="70" fill="${color}"/><circle cx="195" cy="40" r="16" fill="${accent}"/>`,
    cloud: `<circle cx="90" cy="100" r="35" fill="${color}"/><circle cx="130" cy="85" r="45" fill="${color}"/><circle cx="170" cy="105" r="30" fill="${color}"/><rect x="60" y="105" width="140" height="30" fill="${color}"/><path d="M80 150 l-8 20 M115 150 l-8 20 M150 150 l-8 20" stroke="${accent}" stroke-width="5"/>`,
    sun: `<circle cx="120" cy="95" r="40" fill="${accent}"/>${Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4; return `<line x1="${120 + Math.cos(a) * 52}" y1="${95 + Math.sin(a) * 52}" x2="${120 + Math.cos(a) * 70}" y2="${95 + Math.sin(a) * 70}" stroke="${color}" stroke-width="7"/>`; }).join('')}`,
    lungs: `<path d="M115 40 L115 90 M125 40 L125 90" stroke="${accent}" stroke-width="8"/><path d="M110 80 q-60 -10 -60 60 q0 25 30 20 q30 -5 30 -40 Z" fill="${color}"/><path d="M130 80 q60 -10 60 60 q0 25 -30 20 q-30 -5 -30 -40 Z" fill="${color}"/>`,
    bike: `<circle cx="70" cy="125" r="35" fill="none" stroke="${color}" stroke-width="8"/><circle cx="170" cy="125" r="35" fill="none" stroke="${color}" stroke-width="8"/><path d="M70 125 L105 70 L150 70 L170 125 M105 70 L125 125 L150 70" stroke="${accent}" stroke-width="7" fill="none"/>`,
    clock: `<circle cx="120" cy="95" r="60" fill="${color}"/><path d="M120 95 L120 55 M120 95 L150 110" stroke="${accent}" stroke-width="8" stroke-linecap="round"/>`,
    people: `<circle cx="85" cy="70" r="20" fill="${color}"/><rect x="60" y="95" width="50" height="65" rx="20" fill="${color}"/><circle cx="155" cy="70" r="20" fill="${accent}"/><rect x="130" y="95" width="50" height="65" rx="20" fill="${accent}"/>`,
    calendar: `<rect x="50" y="45" width="140" height="115" rx="8" fill="${color}"/><rect x="50" y="45" width="140" height="28" rx="8" fill="${accent}"/>${Array.from({ length: 9 }, (_, i) => `<rect x="${65 + (i % 3) * 40}" y="${85 + Math.floor(i / 3) * 24}" width="28" height="16" fill="#fff" opacity="0.8"/>`).join('')}`,
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 190" width="240" height="190"><title>${title}</title><desc>tags: ${tags.join(', ')}</desc><rect width="240" height="190" fill="#f6f3ee"/>${shapes[shape]}</svg>\n`;
}

function write(id, meta, rows, images) {
  const dir = join(root, id);
  mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(dir, 'data.csv'), toCsv(rows));
  writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  for (const img of images) writeFileSync(join(dir, 'images', `${img.file}.svg`), illustration(img));
}

// 1. Coffee chain sales
{
  const r = rng(7);
  const rows = [];
  const regions = { North: 1.0, South: 0.8, East: 1.25, West: 0.95 };
  const products = { Espresso: [2.6, 900], Latte: [4.1, 1200], 'Cold Brew': [4.6, 500], Tea: [3.0, 450] };
  months(2024, 24).forEach((m, i) => {
    const mon = i % 12;
    for (const [reg, rf] of Object.entries(regions)) {
      for (const [prod, [price, base]] of Object.entries(products)) {
        for (const ch of ['Store', 'Online']) {
          const summer = Math.sin(((mon - 3) / 12) * 2 * Math.PI);
          let season = 1;
          if (prod === 'Cold Brew') season = 1 + 0.7 * summer;
          if (prod === 'Latte' || prod === 'Tea') season = 1 - 0.2 * summer;
          const growth = 1 + i * (ch === 'Online' ? 0.035 : 0.006);
          const chf = ch === 'Online' ? 0.3 : 1;
          const units = Math.round(base * rf * season * growth * chf * (0.88 + r() * 0.24));
          rows.push({ month: m, region: reg, product: prod, channel: ch, units, revenue: round(units * price * (ch === 'Online' ? 1.08 : 1), 2) });
        }
      }
    }
  });
  write('coffee-sales', {
    id: 'coffee-sales',
    title: 'Bean & Co. coffee sales 2024–2025',
    description: 'Monthly unit sales and revenue of a fictional coffee chain, by region, product and sales channel.',
    source: 'Synthetic data generated for this demo',
    columns: { month: 'Calendar month (YYYY-MM)', region: 'Sales region', product: 'Drink', channel: 'Store counter or online order', units: 'Cups sold', revenue: 'Revenue in EUR' },
  }, rows, [
    { file: 'coffee-cup', title: 'Coffee cup', tags: ['coffee', 'espresso', 'latte', 'product', 'drink', 'cup'], color: '#6b4226', accent: '#c89f73', shape: 'cup' },
    { file: 'region-map', title: 'Regional map', tags: ['region', 'map', 'north', 'south', 'east', 'west', 'geography'], color: '#8fb996', accent: '#2d6a4f', shape: 'map' },
    { file: 'growth', title: 'Growth bars', tags: ['growth', 'trend', 'month', 'increase', 'time'], color: '#9db4c0', accent: '#e07a5f', shape: 'growth' },
    { file: 'revenue-bag', title: 'Money bag', tags: ['revenue', 'sales', 'money', 'income', 'price'], color: '#e9c46a', accent: '#6b4226', shape: 'bag' },
    { file: 'online-order', title: 'Online ordering', tags: ['online', 'channel', 'digital', 'web', 'order'], color: '#577590', accent: '#cde4f0', shape: 'laptop' },
  ]);
}

// 2. European city air quality
{
  const r = rng(11);
  const cities = { Amsterdam: [11, 26, 10, 1], Berlin: [14, 24, 10, 0.9], Madrid: [10, 30, 16, 0.4], Warsaw: [22, 23, 9, 0.8], Milan: [25, 35, 14, 0.6], Paris: [13, 31, 12, 0.85] };
  const rows = [];
  months(2025, 12).forEach((m, i) => {
    const winter = Math.cos((i / 12) * 2 * Math.PI);
    for (const [city, [pm, no2, t, rain]] of Object.entries(cities)) {
      rows.push({
        city, month: m,
        pm25: round(pm * (1 + 0.45 * winter) * (0.85 + r() * 0.3), 1),
        no2: round(no2 * (1 + 0.2 * winter) * (0.85 + r() * 0.3), 1),
        temperature: round(t - 8 * winter + (r() - 0.5) * 2, 1),
        rainy_days: Math.max(1, Math.round((12 + 3 * winter) * rain * (0.8 + r() * 0.4))),
      });
    }
  });
  write('city-air', {
    id: 'city-air',
    title: 'Air quality in six European cities, 2025',
    description: 'Monthly mean PM2.5 and NO2 concentrations (µg/m³), mean temperature (°C) and number of rainy days.',
    source: 'Synthetic data generated for this demo',
    columns: { city: 'City', month: 'Calendar month (YYYY-MM)', pm25: 'Mean PM2.5 µg/m³ (WHO annual guideline 5)', no2: 'Mean NO2 µg/m³ (WHO annual guideline 10)', temperature: 'Mean temperature °C', rainy_days: 'Days with rain' },
  }, rows, [
    { file: 'skyline', title: 'City skyline', tags: ['city', 'urban', 'amsterdam', 'berlin', 'madrid', 'warsaw', 'milan', 'paris'], color: '#6c757d', accent: '#f4a261', shape: 'city' },
    { file: 'smog-cloud', title: 'Polluted cloud', tags: ['pollution', 'pm25', 'no2', 'smog', 'air', 'rain', 'rainy_days'], color: '#adb5bd', accent: '#457b9d', shape: 'cloud' },
    { file: 'sun', title: 'Sun', tags: ['temperature', 'summer', 'heat', 'weather', 'season'], color: '#f4a261', accent: '#e9c46a', shape: 'sun' },
    { file: 'lungs', title: 'Lungs', tags: ['health', 'pm25', 'breathing', 'who', 'guideline'], color: '#e5989b', accent: '#6d6875', shape: 'lungs' },
    { file: 'calendar', title: 'Calendar', tags: ['month', 'season', 'time', 'trend', 'year'], color: '#90be6d', accent: '#43aa8b', shape: 'calendar' },
  ]);
}

// 3. Bike sharing
{
  const r = rng(23);
  const stations = { Central: 1.4, Harbor: 0.9, University: 1.15, Park: 0.8, Market: 1.0 };
  const rows = [];
  months(2025, 12).forEach((m, i) => {
    const summer = Math.sin(((i - 3) / 12) * 2 * Math.PI);
    for (const [st, f] of Object.entries(stations)) {
      for (const dt of ['Weekday', 'Weekend']) {
        const weekendBoost = dt === 'Weekend' ? (st === 'Park' || st === 'Harbor' ? 1.3 : 0.6) : 1;
        const uniDip = st === 'University' && (i === 6 || i === 7) ? 0.55 : 1;
        rows.push({
          station: st, month: m, day_type: dt,
          rides: Math.round(4200 * f * weekendBoost * uniDip * (1 + 0.45 * summer) * (0.9 + r() * 0.2)),
          avg_minutes: round((dt === 'Weekend' ? 24 : 14) * (1 + 0.15 * summer) * (0.9 + r() * 0.2), 1),
          member_share: round(Math.min(0.95, (dt === 'Weekday' ? 0.72 : 0.45) * (0.9 + r() * 0.2)), 2),
        });
      }
    }
  });
  write('bike-share', {
    id: 'bike-share',
    title: 'City bike-share rides 2025',
    description: 'Monthly rides per docking station, split into weekdays and weekends, with average trip duration and share of rides by members.',
    source: 'Synthetic data generated for this demo',
    columns: { station: 'Docking station', month: 'Calendar month (YYYY-MM)', day_type: 'Weekday or weekend', rides: 'Number of rides started', avg_minutes: 'Average ride length in minutes', member_share: 'Share of rides by subscription members (0–1)' },
  }, rows, [
    { file: 'bike', title: 'Bicycle', tags: ['bike', 'ride', 'rides', 'cycling', 'station'], color: '#264653', accent: '#2a9d8f', shape: 'bike' },
    { file: 'clock', title: 'Clock', tags: ['duration', 'minutes', 'avg_minutes', 'time', 'trip'], color: '#e9c46a', accent: '#264653', shape: 'clock' },
    { file: 'members', title: 'Members', tags: ['member', 'members', 'member_share', 'people', 'subscription', 'users'], color: '#2a9d8f', accent: '#e76f51', shape: 'people' },
    { file: 'calendar', title: 'Calendar', tags: ['month', 'weekend', 'weekday', 'day_type', 'season', 'trend'], color: '#90be6d', accent: '#43aa8b', shape: 'calendar' },
    { file: 'sun', title: 'Summer sun', tags: ['summer', 'season', 'weather', 'park', 'harbor'], color: '#f4a261', accent: '#e9c46a', shape: 'sun' },
  ]);
}
console.log('datasets written to', root);
