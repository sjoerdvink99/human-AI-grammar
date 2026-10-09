// Synthetic, seeded open-data catalog for the fictional "Merrow Valley" region.
// Everything is deterministic so the app runs offline.
import type { Dataset, DatasetMeta, Row, Station, Topic } from "../shared/types.ts";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(str: string) {
  let h = 2166136261;
  for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

// ---- Region geometry (km grid, 0..60 x 0..40) ---------------------------------
export const DISTRICTS: { name: string; polygon: [number, number][] }[] = [
  { name: "Harbour", polygon: [[0, 0], [20, 0], [22, 14], [0, 16]] },
  { name: "Old Town", polygon: [[20, 0], [40, 0], [38, 18], [22, 14]] },
  { name: "Eastfield", polygon: [[40, 0], [60, 0], [60, 20], [38, 18]] },
  { name: "Northbank", polygon: [[0, 16], [22, 14], [24, 40], [0, 40]] },
  { name: "Millbrook", polygon: [[22, 14], [38, 18], [40, 40], [24, 40]] },
  { name: "Highmoor", polygon: [[38, 18], [60, 20], [60, 40], [40, 40]] },
];
export const RIVERS: { name: string; line: [number, number][] }[] = [
  { name: "River Merrow", line: [[60, 34], [48, 30], [38, 24], [28, 20], [18, 12], [8, 6], [0, 4]] },
  { name: "Mill Brook", line: [[30, 40], [31, 32], [33, 25], [38, 24]] },
];
export const ROADS: { name: string; line: [number, number][] }[] = [
  { name: "A1 Ring", line: [[4, 2], [30, 6], [56, 10], [56, 36], [30, 38], [4, 34], [4, 2]] },
  { name: "Valley Road", line: [[0, 22], [20, 20], [40, 14], [60, 12]] },
  { name: "Moor Lane", line: [[50, 40], [46, 28], [44, 18]] },
];

function pointInPolygon(x: number, y: number, poly: [number, number][]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function districtOf(x: number, y: number) {
  return DISTRICTS.find((d) => pointInPolygon(x, y, d.polygon))?.name ?? "Harbour";
}

const SITE_TYPES = ["roadside", "urban background", "industrial", "rural"];
const STATION_NAMES = [
  "Quay Street", "Lantern Square", "Market Hall", "Ferry Point", "Ash Grove", "Tanners Row",
  "Kiln Yard", "Beacon Hill", "Willow Park", "Station Road", "Fen Gate", "Cooper Lane",
  "Heath Cross", "Saltmarsh", "Granary Wharf", "Orchard Close",
];

function makeStations(seed: string, n: number, prefix: string): Station[] {
  const r = rng(hash(seed));
  return Array.from({ length: n }, (_, i) => {
    const x = Math.round((2 + r() * 56) * 10) / 10;
    const y = Math.round((2 + r() * 36) * 10) / 10;
    return {
      id: `${prefix}${String(i + 1).padStart(2, "0")}`,
      name: STATION_NAMES[(hash(seed + i) + i) % STATION_NAMES.length] + ` ${i + 1}`,
      district: districtOf(x, y),
      siteType: SITE_TYPES[Math.floor(r() * SITE_TYPES.length)],
      x,
      y,
    };
  });
}

interface Spec {
  id: string;
  title: string;
  description: string;
  collection: DatasetMeta["collection"];
  topic: Topic;
  variable: string;
  unit: string;
  publisher: string;
  start: string;
  end: string;
  tags: string[];
  nStations: number;
  base: number;
  seasonal: number; // amplitude, positive = winter peak
  weekly: number; // weekday vs weekend difference
  noise: number;
  trend: number; // per year
  min?: number;
  spiky?: boolean;
}

const SPECS: Spec[] = [
  { id: "aq-pm25", title: "Fine particulate matter (PM2.5) daily means", description: "Daily mean fine particulate matter (PM2.5) measured by the municipal air quality network.", collection: "Environment", topic: "air quality", variable: "pm25", unit: "µg/m³", publisher: "Merrow Environment Agency", start: "2023-01-01", end: "2025-12-31", tags: ["air quality", "particulates", "health", "pollution"], nStations: 9, base: 11, seasonal: 5, weekly: 2, noise: 4, trend: -0.6, min: 1, spiky: true },
  { id: "aq-no2", title: "Nitrogen dioxide (NO2) daily means", description: "Daily NO2 from roadside and background monitors; strongly linked to traffic.", collection: "Environment", topic: "air quality", variable: "no2", unit: "µg/m³", publisher: "Merrow Environment Agency", start: "2022-01-01", end: "2025-12-31", tags: ["air quality", "traffic", "pollution", "health"], nStations: 10, base: 24, seasonal: 6, weekly: 8, noise: 6, trend: -1.2, min: 2 },
  { id: "aq-o3", title: "Ground-level ozone", description: "Daily maximum 8-hour mean ozone; peaks in sunny summer weather.", collection: "Environment", topic: "air quality", variable: "o3", unit: "µg/m³", publisher: "Merrow Environment Agency", start: "2023-01-01", end: "2025-12-31", tags: ["air quality", "ozone", "summer", "pollution"], nStations: 6, base: 60, seasonal: -22, weekly: -3, noise: 10, trend: 0.5, min: 5 },
  { id: "wx-temp", title: "Daily mean air temperature", description: "Weather station daily mean temperature for the valley.", collection: "Environment", topic: "climate & weather", variable: "temperature", unit: "°C", publisher: "Valley Weather Service", start: "2020-01-01", end: "2025-12-31", tags: ["weather", "climate", "heat", "temperature"], nStations: 7, base: 11, seasonal: -8, weekly: 0, noise: 2.5, trend: 0.08 },
  { id: "wx-rain", title: "Daily rainfall totals", description: "Rain gauge daily precipitation totals.", collection: "Environment", topic: "climate & weather", variable: "rainfall", unit: "mm", publisher: "Valley Weather Service", start: "2020-01-01", end: "2025-12-31", tags: ["weather", "rain", "flooding", "climate"], nStations: 8, base: 2.2, seasonal: 1, weekly: 0, noise: 3, trend: 0, min: 0, spiky: true },
  { id: "wa-level", title: "River Merrow water levels", description: "Daily mean water level at river gauging stations.", collection: "Water", topic: "water", variable: "river_level", unit: "m", publisher: "Merrow Water Board", start: "2021-01-01", end: "2025-12-31", tags: ["river", "flooding", "water"], nStations: 6, base: 1.6, seasonal: 0.5, weekly: 0, noise: 0.25, trend: 0.02, min: 0.2 },
  { id: "wa-quality", title: "Surface water nitrate", description: "Nitrate concentrations from river and brook sampling points.", collection: "Water", topic: "water", variable: "nitrate", unit: "mg/l", publisher: "Merrow Water Board", start: "2022-01-01", end: "2025-12-31", tags: ["water quality", "agriculture", "river"], nStations: 7, base: 14, seasonal: 4, weekly: 0, noise: 3, trend: -0.4, min: 0.5 },
  { id: "mo-bike", title: "Bicycle counter daily counts", description: "Automatic cycle counters on main cycle routes.", collection: "Mobility", topic: "mobility", variable: "bike_count", unit: "bikes/day", publisher: "Merrow City Transport", start: "2022-01-01", end: "2025-12-31", tags: ["cycling", "mobility", "active travel"], nStations: 8, base: 1400, seasonal: -450, weekly: 500, noise: 180, trend: 60, min: 0 },
  { id: "mo-traffic", title: "Road traffic volumes", description: "Daily motor vehicle counts from induction loops.", collection: "Mobility", topic: "mobility", variable: "traffic_volume", unit: "vehicles/day", publisher: "Merrow City Transport", start: "2021-01-01", end: "2025-12-31", tags: ["traffic", "roads", "congestion", "mobility"], nStations: 10, base: 18000, seasonal: 1200, weekly: 5000, noise: 1500, trend: -200, min: 0 },
  { id: "no-noise", title: "Environmental noise levels", description: "Daily Lden noise level from street sensors.", collection: "Environment", topic: "noise", variable: "noise_db", unit: "dB(A)", publisher: "Merrow Environment Agency", start: "2024-01-01", end: "2025-12-31", tags: ["noise", "traffic", "health", "nightlife"], nStations: 6, base: 58, seasonal: 1, weekly: 4, noise: 2, trend: 0 },
  { id: "en-power", title: "District electricity consumption", description: "Daily electricity use per substation.", collection: "Energy", topic: "energy", variable: "electricity_mwh", unit: "MWh", publisher: "Valley Grid Co.", start: "2021-01-01", end: "2025-12-31", tags: ["energy", "electricity", "consumption", "heating"], nStations: 6, base: 320, seasonal: 70, weekly: 40, noise: 18, trend: 4, min: 0 },
  { id: "en-solar", title: "Rooftop solar generation", description: "Daily yield of monitored rooftop PV installations.", collection: "Energy", topic: "energy", variable: "solar_kwh", unit: "kWh", publisher: "Valley Grid Co.", start: "2022-01-01", end: "2025-12-31", tags: ["energy", "solar", "renewables", "climate"], nStations: 7, base: 420, seasonal: -320, weekly: 0, noise: 120, trend: 40, min: 0 },
];

const LAST_UPDATED: Record<string, string> = {
  "aq-pm25": "2026-01-04", "aq-no2": "2026-01-02", "aq-o3": "2025-11-20", "wx-temp": "2026-01-05",
  "wx-rain": "2026-01-05", "wa-level": "2025-12-15", "wa-quality": "2025-08-30", "mo-bike": "2025-12-01",
  "mo-traffic": "2025-10-10", "no-noise": "2026-01-01", "en-power": "2025-12-20", "en-solar": "2025-09-01",
};

export const CATALOG: DatasetMeta[] = SPECS.map((s) => {
  const stations = makeStations(s.id, s.nStations, s.id.split("-")[1].slice(0, 2).toUpperCase());
  return {
    id: s.id,
    title: s.title,
    description: s.description,
    collection: s.collection,
    topic: s.topic,
    variable: s.variable,
    unit: s.unit,
    publisher: s.publisher,
    start: s.start,
    end: s.end,
    lastUpdated: LAST_UPDATED[s.id],
    tags: s.tags,
    districts: [...new Set(stations.map((st) => st.district))].sort(),
    stations,
  };
});

/** Vocabulary model_2 must assign from (validated server-side). */
export const VOCABULARY: string[] = [
  ...new Set([
    ...CATALOG.map((d) => `variable:${d.variable}`),
    ...DISTRICTS.map((d) => `place:${d.name}`),
    ...["2020", "2021", "2022", "2023", "2024", "2025"].map((y) => `year:${y}`),
    ...CATALOG.flatMap((d) => d.tags.map((t) => `tag:${t}`)),
    "none",
  ]),
];

const rowCache = new Map<string, Row[]>();
export function loadDataset(id: string): Dataset | undefined {
  const meta = CATALOG.find((d) => d.id === id);
  const spec = SPECS.find((s) => s.id === id);
  if (!meta || !spec) return undefined;
  if (!rowCache.has(id)) {
    const rows: Row[] = [];
    const start = Date.parse(spec.start + "T00:00:00Z");
    const end = Date.parse(spec.end + "T00:00:00Z");
    for (const st of meta.stations) {
      const r = rng(hash(id + st.id));
      const siteFactor =
        st.siteType === "roadside" ? 1.25 : st.siteType === "industrial" ? 1.15 : st.siteType === "rural" ? 0.75 : 1;
      const offset = (r() - 0.5) * spec.noise;
      let ar = 0;
      for (let t = start; t <= end; t += 86400000) {
        const d = new Date(t);
        const doy = (t - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000;
        const years = (t - start) / (365.25 * 86400000);
        const weekend = d.getUTCDay() === 0 || d.getUTCDay() === 6;
        ar = 0.6 * ar + (r() - 0.5) * 2 * spec.noise;
        let v =
          spec.base * siteFactor +
          spec.seasonal * Math.cos((2 * Math.PI * doy) / 365.25) +
          (weekend ? -spec.weekly / 2 : spec.weekly / 2 / 2.5) +
          spec.trend * years +
          ar +
          offset;
        if (spec.spiky && r() < 0.04) v += spec.base * (1 + r() * 2);
        if (spec.min !== undefined) v = Math.max(spec.min, v);
        rows.push({ date: d.toISOString().slice(0, 10), t, station: st.id, value: Math.round(v * 100) / 100 });
      }
    }
    rowCache.set(id, rows);
  }
  return { ...meta, rows: rowCache.get(id)! };
}
