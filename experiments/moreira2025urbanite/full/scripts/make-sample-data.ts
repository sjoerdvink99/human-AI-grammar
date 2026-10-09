// Generates small synthetic urban datasets (deterministic) into data/samples.
import fs from 'node:fs';
import path from 'node:path';

let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(2 * Math.PI * rand());
const pick = <T>(xs: T[], w?: number[]) => {
  if (!w) return xs[Math.floor(rand() * xs.length)];
  const t = rand() * w.reduce((a, b) => a + b, 0);
  let acc = 0;
  for (let i = 0; i < xs.length; i++) if ((acc += w[i]) >= t) return xs[i];
  return xs[xs.length - 1];
};

const boroughs = [
  { name: 'Manhattan', lat: 40.7831, lon: -73.9712, sLat: 0.035, sLon: 0.018, h: 90 },
  { name: 'Brooklyn', lat: 40.6782, lon: -73.9442, sLat: 0.04, sLon: 0.045, h: 18 },
  { name: 'Queens', lat: 40.7282, lon: -73.7949, sLat: 0.045, sLon: 0.06, h: 14 },
  { name: 'Bronx', lat: 40.8448, lon: -73.8648, sLat: 0.03, sLon: 0.035, h: 16 },
];
const where = () => {
  const b = pick(boroughs, [3, 3, 2.5, 1.5]);
  return { b, lat: +(b.lat + gauss() * b.sLat).toFixed(5), lon: +(b.lon + gauss() * b.sLon).toFixed(5) };
};
const toCsv = (rows: Record<string, unknown>[]) => [Object.keys(rows[0]).join(','), ...rows.map((r) => Object.values(r).join(','))].join('\n') + '\n';

const dir = path.resolve('data/samples');
fs.mkdirSync(dir, { recursive: true });

const buildings = Array.from({ length: 1500 }, (_, i) => {
  const { b, lat, lon } = where();
  const height = Math.max(4, Math.round(b.h * Math.exp(gauss() * 0.7)));
  return { building_id: i + 1, borough: b.name, lat, lon, height_m: height, floors: Math.max(1, Math.round(height / 3.5)), year_built: Math.round(1890 + rand() * 130), land_use: pick(['residential', 'commercial', 'mixed', 'industrial', 'public'], [5, 2, 2, 0.6, 0.6]) };
});
fs.writeFileSync(path.join(dir, 'buildings.csv'), toCsv(buildings));

const types = ['Noise', 'Heat/Hot Water', 'Illegal Parking', 'Street Condition', 'Rodent', 'Blocked Driveway'];
const complaints = Array.from({ length: 4000 }, (_, i) => {
  const { b, lat, lon } = where();
  const month = 1 + Math.floor(rand() * 12);
  const type = pick(types, [b.name === 'Manhattan' ? 5 : 3, month <= 3 || month >= 11 ? 4 : 0.5, 2, 1.5, 1, 1.5]);
  const hour = type === 'Noise' ? (20 + Math.floor(rand() * 8)) % 24 : Math.floor(rand() * 24);
  return { complaint_id: 100000 + i, created_date: `2024-${String(month).padStart(2, '0')}-${String(1 + Math.floor(rand() * 28)).padStart(2, '0')}`, hour, complaint_type: type, borough: b.name, lat, lon, resolution_hours: +(Math.abs(gauss()) * 48 + 2).toFixed(1) };
});
fs.writeFileSync(path.join(dir, 'complaints_311.csv'), toCsv(complaints));

const sensors = boroughs.flatMap((b) =>
  Array.from({ length: 6 }, (_, s) => {
    const lat = +(b.lat + gauss() * b.sLat).toFixed(5);
    const lon = +(b.lon + gauss() * b.sLon).toFixed(5);
    return Array.from({ length: 24 * 7 }, (_, t) => {
      const hour = t % 24;
      const day = Math.floor(t / 24);
      return { sensor_id: `${b.name.slice(0, 2).toUpperCase()}${s + 1}`, borough: b.name, lat, lon, timestamp: `2024-07-${String(1 + day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00`, temperature_c: +(26 + 5 * Math.sin(((hour - 9) / 24) * 2 * Math.PI) + (b.name === 'Manhattan' ? 1.5 : 0) + gauss() * 0.8).toFixed(2) };
    });
  }).flat(),
);
fs.writeFileSync(path.join(dir, 'temperature_sensors.csv'), toCsv(sensors));
console.log('wrote', fs.readdirSync(dir));
