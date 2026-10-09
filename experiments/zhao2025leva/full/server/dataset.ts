// data_1: a bundled synthetic hotel-review dataset, generated deterministically.
// It has numeric (price, rating), categorical (city, category), temporal (date) and text fields,
// with a few planted patterns so the insight functions have something to find.
import type { Review } from "../shared/types.ts";

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CITIES = ["Lisbon", "Paris", "Berlin", "Rome", "Amsterdam"] as const;
const CATEGORIES = ["Budget", "Midscale", "Luxury"] as const;
const BASE_PRICE: Record<string, number> = { Budget: 70, Midscale: 130, Luxury: 290 };
const CITY_FACTOR: Record<string, number> = { Lisbon: 0.85, Paris: 1.35, Berlin: 0.9, Rome: 1.1, Amsterdam: 1.25 };
const HOTELS: Record<string, string[]> = {
  Lisbon: ["Casa Alfama", "Tejo View", "Hotel Miradouro"],
  Paris: ["Le Petit Marais", "Hôtel Lumière", "Rive Gauche Suites"],
  Berlin: ["Spree Loft", "Mitte Inn", "Hotel Kastanie"],
  Rome: ["Albergo Trevi", "Domus Aventino", "Hotel Pantheon"],
  Amsterdam: ["Canal House", "Hotel Jordaan", "Amstel Rooms"],
};

const POSITIVE = [
  "The staff were incredibly friendly and helpful.",
  "Spotless room and a very comfortable bed.",
  "Great location, everything within walking distance.",
  "Breakfast was varied and fresh.",
  "Check-in was quick and smooth.",
  "Lovely view from the balcony.",
  "Quiet at night, slept really well.",
];
const NEGATIVE = [
  "The room was smaller than in the photos.",
  "Wi-Fi kept dropping in the evening.",
  "Bathroom needed a renovation.",
  "Staff at reception seemed uninterested.",
  "Breakfast was overpriced for what it offered.",
  "Air conditioning was loud and barely worked.",
];
const NOISE = [
  "Street noise from the bars kept us awake until 3am.",
  "Very noisy at night because of the nightlife below.",
  "Thin walls; we could hear the neighbours and the street.",
];
const OVERPRICED = [
  "Far too expensive for what you get.",
  "Not worth the price at all, felt like a tourist trap.",
  "The price was steep and the service did not match it.",
];
const VALUE = [
  "Excellent value for money.",
  "Cheap but clean, would definitely return.",
  "Hard to beat for the price.",
];

function pick<T>(rand: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rand() * arr.length)];
}

export function generateDataset(n = 240, seed = 42): Review[] {
  const rand = mulberry32(seed);
  const start = Date.UTC(2023, 0, 1);
  const span = Date.UTC(2024, 11, 31) - start;
  const rows: Review[] = [];
  for (let id = 1; id <= n; id++) {
    const city = pick(rand, CITIES);
    const category = pick(rand, CATEGORIES);
    const hotel = pick(rand, HOTELS[city]);
    const t = start + rand() * span;
    const date = new Date(t).toISOString().slice(0, 10);
    const yearFrac = (t - start) / span;
    let price = BASE_PRICE[category] * CITY_FACTOR[city] * (0.8 + rand() * 0.45) * (1 + 0.15 * yearFrac);
    // base rating, with planted effects
    let rating = 3.6 + (rand() - 0.5) * 2.2;
    let noisy = false;
    let overpriced = false;
    let value = false;
    if (city === "Lisbon" && rand() < 0.55) {
      noisy = true;
      rating -= 1.2;
    }
    if (city === "Paris" && category === "Luxury" && rand() < 0.65) {
      overpriced = true;
      rating -= 1.4;
    }
    if (city === "Berlin" && category === "Budget") {
      value = true;
      rating += 0.8;
    }
    if (city === "Amsterdam") rating -= 0.9 * yearFrac; // declining trend
    if (rand() < 0.03) price *= 2.6; // outliers
    rating = Math.max(1, Math.min(5, Math.round(rating * 2) / 2));
    price = Math.round(price);

    const sentences: string[] = [];
    const nPos = rating >= 4 ? 2 : rating >= 3 ? 1 : 0;
    const nNeg = rating <= 2 ? 2 : rating < 3.5 ? 1 : 0;
    for (let i = 0; i < nPos; i++) sentences.push(pick(rand, POSITIVE));
    for (let i = 0; i < nNeg; i++) sentences.push(pick(rand, NEGATIVE));
    if (noisy) sentences.push(pick(rand, NOISE));
    if (overpriced) sentences.push(pick(rand, OVERPRICED));
    if (value) sentences.push(pick(rand, VALUE));
    if (sentences.length === 0) sentences.push("An average stay, nothing special.");
    const text = Array.from(new Set(sentences)).join(" ");
    rows.push({ id, hotel, city, category, date, price, rating, text });
  }
  return rows;
}

export const DATASET: Review[] = generateDataset();
