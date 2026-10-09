import type { Dataset, Row } from "../types";

// Deterministic synthetic sample datasets (r1 sources).

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function cityTemperatures(): Dataset {
  const r = rng(7);
  const cities: [string, string, number, number, number][] = [
    // name, region, mean temp, amplitude, rainfall base
    ["Amsterdam", "Europe", 10.5, 7, 70],
    ["Madrid", "Europe", 15, 10, 35],
    ["Oslo", "Europe", 6, 10, 65],
    ["Cairo", "Africa", 22, 7, 3],
    ["Nairobi", "Africa", 18, 2, 80],
    ["Sydney", "Oceania", 18, 5, 100],
    ["Auckland", "Oceania", 15.5, 4, 95],
    ["Toronto", "Americas", 8.5, 14, 70],
    ["Buenos Aires", "Americas", 17.5, 6, 90],
    ["Mumbai", "Asia", 27.5, 2.5, 200],
    ["Tokyo", "Asia", 16, 10, 130],
    ["Singapore", "Asia", 27.5, 1, 180],
  ];
  const rows: Row[] = [];
  for (const [city, region, mean, amp, rain] of cities) {
    const southern = ["Sydney", "Auckland", "Buenos Aires", "Nairobi"].includes(city) ? -1 : 1;
    const monsoon = city === "Mumbai";
    for (let year = 2022; year <= 2024; year++) {
      for (let m = 0; m < 12; m++) {
        const season = -Math.cos(((m + 0.5) / 12) * 2 * Math.PI) * southern;
        const warming = (year - 2022) * 0.25;
        const temperature = +(mean + amp * season + warming + (r() - 0.5) * 2).toFixed(1);
        const rainfall = monsoon
          ? +(m >= 5 && m <= 8 ? 400 + r() * 300 : 5 + r() * 20).toFixed(0)
          : +(rain * (1 + 0.4 * Math.sin((m / 12) * 2 * Math.PI)) * (0.6 + r() * 0.8)).toFixed(0);
        rows.push({ date: Date.UTC(year, m, 1), city, region, temperature, rainfall });
      }
    }
  }
  return {
    name: "City climate (monthly, 2022–2024)",
    fields: [
      { name: "date", type: "date" },
      { name: "city", type: "string" },
      { name: "region", type: "string" },
      { name: "temperature", type: "number" },
      { name: "rainfall", type: "number" },
    ],
    rows,
  };
}

function productSales(): Dataset {
  const r = rng(42);
  const products: [string, string, number, "up" | "down" | "flat" | "spike" | "seasonal" | "vshape"][] = [
    ["Trail Shoe", "Footwear", 120, "up"],
    ["City Sneaker", "Footwear", 200, "flat"],
    ["Rain Boot", "Footwear", 60, "seasonal"],
    ["Down Jacket", "Apparel", 90, "seasonal"],
    ["Linen Shirt", "Apparel", 70, "down"],
    ["Wool Socks", "Apparel", 150, "vshape"],
    ["Smart Watch", "Electronics", 40, "spike"],
    ["Earbuds", "Electronics", 110, "up"],
    ["Power Bank", "Electronics", 80, "down"],
    ["Yoga Mat", "Sports", 55, "vshape"],
    ["Water Bottle", "Sports", 130, "flat"],
    ["Bike Light", "Sports", 45, "spike"],
  ];
  const rows: Row[] = [];
  const start = Date.UTC(2024, 0, 1);
  const weeks = 52;
  for (const [product, category, base, shape] of products) {
    const price = +(10 + r() * 140).toFixed(2);
    for (let w = 0; w < weeks; w++) {
      const t = w / (weeks - 1);
      let f = 1;
      if (shape === "up") f = 0.6 + 0.9 * t;
      if (shape === "down") f = 1.4 - 0.9 * t;
      if (shape === "seasonal") f = 1 + 0.7 * Math.cos(t * 2 * Math.PI);
      if (shape === "spike") f = 1 + 2.5 * Math.exp(-((t - 0.65) ** 2) / 0.003);
      if (shape === "vshape") f = 0.5 + 1.6 * Math.abs(t - 0.5);
      const units = Math.max(0, Math.round(base * f * (0.85 + r() * 0.3)));
      rows.push({
        week: start + w * 7 * 86400000,
        product,
        category,
        units,
        revenue: +(units * price).toFixed(2),
        price,
      });
    }
  }
  return {
    name: "Product sales (weekly, 2024)",
    fields: [
      { name: "week", type: "date" },
      { name: "product", type: "string" },
      { name: "category", type: "string" },
      { name: "units", type: "number" },
      { name: "revenue", type: "number" },
      { name: "price", type: "number" },
    ],
    rows,
  };
}

function once(f: () => Dataset): () => Dataset {
  let d: Dataset | null = null;
  return () => (d ??= f());
}

export const SAMPLES: { id: string; load: () => Dataset }[] = [
  { id: "climate", load: once(cityTemperatures) },
  { id: "sales", load: once(productSales) },
];
