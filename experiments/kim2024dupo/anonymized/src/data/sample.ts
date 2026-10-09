// A deterministic synthetic dataset bundled so the app works without uploading a file.
import type { Table } from '../types';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export function sampleHousing(n = 400): Table {
  const r = rng(42);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const districts = ['Harbor', 'Old Town', 'Riverside', 'Uplands', 'Market', 'Parkview'];
  const centre: Record<string, number> = { Harbor: 2, 'Old Town': 1, Riverside: 4, Uplands: 9, Market: 1.5, Parkview: 6 };
  const types = ['apartment', 'house', 'townhouse', 'studio'];
  const labels = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const rows = [];
  for (let i = 0; i < n; i++) {
    const district = pick(districts);
    const type = pick(types);
    const bedrooms = type === 'studio' ? 1 : 1 + Math.floor(r() * (type === 'house' ? 5 : 3));
    const area = Math.round(25 + bedrooms * 22 + r() * 30 + (type === 'house' ? 40 : 0));
    const dist = Math.round((centre[district] + (r() - 0.5) * 3) * 10) / 10;
    const year = 1900 + Math.floor(r() * 124);
    const label = labels[Math.min(6, Math.max(0, Math.floor((2024 - year) / 22 + (r() - 0.5) * 2)))];
    const price = Math.round(area * (5.5 - Math.min(dist, 10) * 0.25) * (0.8 + r() * 0.4) + (label < 'C' ? 30 : 0));
    const d = new Date(Date.UTC(2023, 0, 1) + Math.floor(r() * 3 * 365) * 86400000);
    rows.push({
      listing_date: d.toISOString().slice(0, 10),
      district,
      property_type: type,
      bedrooms,
      area_m2: area,
      price_k: price,
      year_built: year,
      distance_km: Math.max(0.2, dist),
      energy_label: label,
    });
  }
  return { name: 'housing (synthetic)', columns: Object.keys(rows[0]), rows };
}
