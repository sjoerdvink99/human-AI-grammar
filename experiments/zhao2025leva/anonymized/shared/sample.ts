// A built-in synthetic dataset (seeded, so it is the same every time) with patterns worth finding.
import type { Row } from "./types";

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

export function coffeeOrders(n = 800): Row[] {
  const r = rng(42);
  const pick = <T,>(xs: T[], w?: number[]): T => {
    const ws = w ?? xs.map(() => 1);
    let t = r() * ws.reduce((a, b) => a + b, 0);
    for (let i = 0; i < xs.length; i++) if ((t -= ws[i]) <= 0) return xs[i];
    return xs[xs.length - 1];
  };
  const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());
  const stores = ["Downtown", "Campus", "Airport", "Riverside"];
  const products: Record<string, { cat: string; price: number }> = {
    Espresso: { cat: "Coffee", price: 2.6 }, Latte: { cat: "Coffee", price: 4.2 }, Cappuccino: { cat: "Coffee", price: 4.0 },
    "Cold Brew": { cat: "Coffee", price: 4.6 }, "Iced Tea": { cat: "Tea", price: 3.4 }, "Hot Tea": { cat: "Tea", price: 2.9 },
    Croissant: { cat: "Food", price: 3.2 }, Sandwich: { cat: "Food", price: 7.5 },
  };
  const rows: Row[] = [];
  for (let i = 0; i < n; i++) {
    const month = 1 + Math.floor(r() * 12);
    const day = 1 + Math.floor(r() * 28);
    const date = `2025-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const summer = Math.cos(((month - 7) / 12) * 2 * Math.PI); // 1 in July, -1 in January
    const temperature = Math.round((12 + 11 * summer + gauss() * 3) * 10) / 10;
    const store = pick(stores, [3, 3, 2, 2]);
    const cold = temperature > 20;
    const product = pick(Object.keys(products), [2, 4, 3, cold ? 6 : 1, cold ? 4 : 1, cold ? 1 : 3, 3, store === "Airport" ? 4 : 2]);
    const p = products[product];
    const markup = store === "Airport" ? 1.35 : 1;
    const size = p.cat === "Food" ? "n/a" : pick(["Small", "Medium", "Large"], [2, 3, store === "Campus" ? 3 : 1.5]);
    const sizeMul = size === "Large" ? 1.25 : size === "Small" ? 0.85 : 1;
    const quantity = 1 + (r() < (store === "Downtown" ? 0.35 : 0.15) ? 1 + Math.floor(r() * 3) : 0);
    const price = Math.round(p.price * markup * sizeMul * 100) / 100;
    const payment = pick(["Card", "Cash", "App"], [5, store === "Riverside" ? 3 : 1, store === "Campus" ? 6 : 2]);
    const wait = Math.max(1, Math.round((store === "Airport" ? 7 : 4) + gauss() * 2 + (quantity - 1) * 1.5));
    const rating = Math.max(1, Math.min(5, Math.round(4.3 - (wait - 4) * 0.25 + gauss() * 0.6)));
    rows.push({ date, store, product, category: p.cat, size, quantity, price, total: Math.round(price * quantity * 100) / 100, payment, temperature_c: temperature, wait_minutes: wait, rating });
  }
  return rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
