// Deterministically generates data/cafe_sales.csv (sample dataset bundled with the app).
import { writeFileSync } from "node:fs";
let s = 42;
const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const stores = ["Downtown", "Campus", "Harbor"];
const drinks = { Espresso: 2.6, Latte: 4.1, "Iced Coffee": 3.6, Tea: 2.9, "Hot Chocolate": 3.8 };
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const rows = ["date,weekday,store,weather,temperature_c,drink,price,quantity,loyalty_member"];
for (let d = 0; d < 90; d++) {
  const date = new Date(Date.UTC(2026, 5, 1 + d));
  const wd = weekdays[(date.getUTCDay() + 6) % 7];
  const weather = pick(["Sunny", "Sunny", "Cloudy", "Rainy"]);
  const temp = Math.round(14 + 10 * rnd() + (weather === "Sunny" ? 5 : weather === "Rainy" ? -4 : 0));
  for (const store of stores) {
    const n = 3 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      let drink = pick(Object.keys(drinks));
      if (temp > 25 && rnd() < 0.5) drink = "Iced Coffee";
      if (weather === "Rainy" && rnd() < 0.3) drink = "Hot Chocolate";
      const base = store === "Campus" ? 2 : store === "Harbor" ? 4 : 3;
      const weekend = wd === "Sat" || wd === "Sun";
      const qty = Math.max(1, Math.round(base + (weekend && store === "Harbor" ? 4 : 0) + (weekend && store === "Campus" ? -1 : 0) + rnd() * 4));
      const price = (drinks[drink] * (store === "Harbor" ? 1.15 : 1)).toFixed(2);
      const loyal = store === "Campus" ? rnd() < 0.6 : rnd() < 0.3;
      rows.push([date.toISOString().slice(0, 10), wd, store, weather, temp, drink, price, qty, loyal].join(","));
    }
  }
}
writeFileSync(new URL("../data/cafe_sales.csv", import.meta.url), rows.join("\n") + "\n");
console.log(`wrote ${rows.length - 1} rows`);
