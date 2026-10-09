// Generates the synthetic sample datasets in web/public/samples (deterministic).
import fs from "node:fs";
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const out = "web/public/samples";
fs.mkdirSync(out, { recursive: true });

// Coffee shop sales: 2025, monthly, 4 stores x 5 products.
const stores = { Harbor: 1.2, Uptown: 1.0, Station: 1.4, Campus: 0.8 };
const products = { Espresso: [3.0, 90], Latte: [4.5, 120], "Cold Brew": [4.0, 60], Tea: [3.2, 50], Pastry: [3.8, 70] };
const rows = [["month", "store", "product", "units", "revenue", "avg_temp_c"]];
for (let m = 1; m <= 12; m++) {
  const temp = Math.round((10 + 12 * Math.sin(((m - 4) / 12) * 2 * Math.PI) + rnd() * 2) * 10) / 10;
  for (const [s, sf] of Object.entries(stores))
    for (const [p, [price, base]] of Object.entries(products)) {
      const season = p === "Cold Brew" ? 1 + (temp - 10) / 15 : p === "Tea" ? 1 - (temp - 10) / 25 : 1;
      const units = Math.max(5, Math.round(base * sf * season * (0.85 + rnd() * 0.3) * 30 / 10));
      rows.push([`2025-${String(m).padStart(2, "0")}-01`, s, p, units, Math.round(units * price * 100) / 100, temp]);
    }
}
fs.writeFileSync(`${out}/coffee_sales.csv`, rows.map((r) => r.join(",")).join("\n") + "\n");

// Weather stations: daily readings, 3 stations, 90 days.
const stations = { Northfield: [4, 0.7], Lakeside: [9, 0.5], Ridgeview: [1, 0.9] };
const w = [["date", "station", "temp_c", "precip_mm", "wind_kmh", "condition"]];
for (let d = 0; d < 90; d++) {
  const date = new Date(Date.UTC(2025, 9, 1 + d)).toISOString().slice(0, 10);
  for (const [s, [t0, wet]] of Object.entries(stations)) {
    const temp = Math.round((t0 + 8 * Math.cos((d / 90) * Math.PI) + (rnd() - 0.5) * 6) * 10) / 10;
    const rain = rnd() < wet * 0.5 ? Math.round(rnd() * 20 * 10) / 10 : 0;
    const wind = Math.round(5 + rnd() * 35);
    const cond = rain > 8 ? "storm" : rain > 0 ? (temp < 1 ? "snow" : "rain") : rnd() < 0.5 ? "sunny" : "cloudy";
    w.push([date, s, temp, rain, wind, cond]);
  }
}
fs.writeFileSync(`${out}/weather.csv`, w.map((r) => r.join(",")).join("\n") + "\n");

// An exported chart spec with inline data, for process 3 (import).
const fruit = ["Apples", "Pears", "Plums", "Cherries", "Figs", "Quince"].map((f, i) => ({ fruit: f, kg_sold: Math.round(40 + rnd() * 200), season: i % 2 ? "autumn" : "summer" }));
fs.writeFileSync(
  `${out}/fruit_spec.json`,
  JSON.stringify({
    $schema: "https://vega.github.io/schema/vega-lite/v5.json",
    title: "Fruit sold at the market",
    data: { values: fruit },
    mark: "bar",
    encoding: { x: { field: "fruit", type: "nominal", sort: "-y" }, y: { field: "kg_sold", type: "quantitative" }, color: { field: "season", type: "nominal" } },
    width: "container",
    height: 300,
  }, null, 2),
);
console.log("samples written");
