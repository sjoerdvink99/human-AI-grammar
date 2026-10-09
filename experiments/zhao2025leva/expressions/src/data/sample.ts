// A seeded synthetic dataset, so the app runs offline with no file.
import type { Dataset, Row } from '../types';

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

export function makeHousingSample(n = 400): Dataset {
  const r = rng(42);
  const gauss = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
  const neighborhoods = [
    { name: 'Harbor', dist: 2, premium: 1.35 },
    { name: 'Old Town', dist: 1, premium: 1.25 },
    { name: 'Riverside', dist: 4, premium: 1.1 },
    { name: 'Northgate', dist: 7, premium: 0.95 },
    { name: 'Westfield', dist: 10, premium: 0.85 },
    { name: 'Pine Hills', dist: 14, premium: 0.9 },
  ];
  const types = ['apartment', 'townhouse', 'detached'];
  const rows: Row[] = [];
  for (let i = 0; i < n; i++) {
    const nb = neighborhoods[Math.floor(r() * neighborhoods.length)];
    const type = nb.dist < 3 ? (r() < 0.7 ? 'apartment' : 'townhouse') : types[Math.floor(r() * 3)];
    const baseArea = type === 'apartment' ? 70 : type === 'townhouse' ? 120 : 170;
    const area = Math.max(30, Math.round(baseArea + gauss() * 30));
    const bedrooms = Math.max(1, Math.min(6, Math.round(area / 40 + gauss() * 0.6)));
    const year = Math.round(nb.dist < 3 ? 1900 + r() * 80 : 1960 + r() * 63);
    const distance = Math.max(0.3, Math.round((nb.dist + gauss() * 1.2) * 10) / 10);
    let price = (2600 * area * nb.premium) * (1 + (year - 1990) / 400) * (1 + gauss() * 0.12);
    if (r() < 0.015) price *= 2.2; // a few luxury outliers
    rows.push({
      neighborhood: nb.name,
      type,
      area_m2: area,
      bedrooms,
      year_built: year,
      distance_km: distance,
      price_k: Math.round(price / 1000),
    });
  }
  return {
    name: 'Housing listings (synthetic)',
    description: 'Synthetic home listings: neighborhood, property type, floor area (m²), bedrooms, year built, distance to city center (km), asking price (thousands).',
    columns: [
      { name: 'neighborhood', type: 'categorical' },
      { name: 'type', type: 'categorical' },
      { name: 'area_m2', type: 'numeric' },
      { name: 'bedrooms', type: 'numeric' },
      { name: 'year_built', type: 'numeric' },
      { name: 'distance_km', type: 'numeric' },
      { name: 'price_k', type: 'numeric' },
    ],
    rows,
  };
}
