// Shared between server and browser: the working region, the option vocabularies
// for run_settings, and the terrain used both to draw domain_map and by tool_3.

export const REGION = { latMin: 30, latMax: 50, lonMin: -5, lonMax: 25 };

export const OPTIONS = {
  icbc: ['GFS', 'ECMWF-IFS', 'ERA5', 'ICON'],
  resolution: [27, 18, 9],
  microphysics: ['Kessler', 'WSM6', 'Thompson', 'Morrison'],
  cumulus: ['Kain-Fritsch', 'Betts-Miller-Janjic', 'Grell-Freitas', 'None'],
  pbl: ['YSU', 'MYJ', 'MYNN'],
};

export const VARIABLES = {
  PRECIP: { label: 'Precipitation', unit: 'mm/h', cmap: 'precip' },
  T2: { label: '2 m temperature', unit: '°C', cmap: 'temp' },
  WSPD10: { label: '10 m wind speed', unit: 'm/s', cmap: 'wind' },
  RH2: { label: '2 m relative humidity', unit: '%', cmap: 'humid' },
  SLP: { label: 'Sea-level pressure', unit: 'hPa', cmap: 'pressure' },
};

export const NEST_RATIO = 3;
export const MAX_CELLS_PER_SIDE = 90;
export const KM_PER_DEG = 111;

// Smooth deterministic terrain (m). Negative values are sea.
const RIDGES = [
  { lat: 46.3, lon: 9.5, a: 2600, sl: 1.3, so: 5.0 },
  { lat: 42.7, lon: 0.5, a: 1900, sl: 0.7, so: 3.2 },
  { lat: 43.5, lon: 13.0, a: 1400, sl: 3.5, so: 1.1 },
  { lat: 40.0, lon: -2.5, a: 900, sl: 3.0, so: 3.0 },
  { lat: 36.8, lon: 3.0, a: 1200, sl: 1.0, so: 6.0 },
  { lat: 48.5, lon: 20.0, a: 1300, sl: 1.2, so: 3.5 },
];
const SEAS = [
  { lat: 38.0, lon: 6.0, a: 2400, sl: 3.2, so: 7.5 },
  { lat: 34.0, lon: 18.0, a: 2600, sl: 3.0, so: 8.0 },
  { lat: 43.0, lon: 15.5, a: 1200, sl: 1.2, so: 2.2 },
  { lat: 33.0, lon: 0.0, a: 300, sl: 2, so: 2 },
];

export function terrain(lat, lon) {
  let h = 350 + 120 * Math.sin(lat * 1.3) * Math.cos(lon * 0.9) + 80 * Math.sin(lon * 2.1 + lat * 0.7);
  for (const r of RIDGES) h += r.a * Math.exp(-((lat - r.lat) ** 2) / (2 * r.sl ** 2) - ((lon - r.lon) ** 2) / (2 * r.so ** 2));
  for (const s of SEAS) h -= s.a * Math.exp(-((lat - s.lat) ** 2) / (2 * s.sl ** 2) - ((lon - s.lon) ** 2) / (2 * s.so ** 2));
  if (lon < -3 && lat > 43) h -= 900 * Math.min(1, (lat - 43) / 1.5); // Atlantic bay
  return h;
}

// Grid geometry for a domain box at a given resolution (km).
export function gridFor(box, resKm) {
  const midLat = (box.latMin + box.latMax) / 2;
  const dlat = resKm / KM_PER_DEG;
  const dlon = resKm / (KM_PER_DEG * Math.cos((midLat * Math.PI) / 180));
  const ny = Math.max(2, Math.round((box.latMax - box.latMin) / dlat));
  const nx = Math.max(2, Math.round((box.lonMax - box.lonMin) / dlon));
  return { lat0: box.latMin + dlat / 2, lon0: box.lonMin + dlon / 2, dlat, dlon, nx, ny };
}
