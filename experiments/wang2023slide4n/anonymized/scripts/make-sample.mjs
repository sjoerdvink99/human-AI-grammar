// Generates samples/coffee_sales.ipynb (a small, pre-executed analysis notebook).
import { writeFileSync } from 'node:fs';
const md = (id, s) => ({ cell_type: 'markdown', id, metadata: {}, source: s });
const code = (id, s, outputs = []) => ({ cell_type: 'code', id, metadata: {}, execution_count: null, outputs, source: s });
const text = (t) => ({ output_type: 'stream', name: 'stdout', text: t });
const data = (d) => ({ output_type: 'execute_result', execution_count: 1, metadata: {}, data: d });
const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const revenue = [8.2,7.9,9.1,10.4,11.8,12.9,13.6,13.1,11.2,10.1,9.0,12.4];
const bar = (vals, labels, title) => {
  const W=480,H=280,max=Math.max(...vals),bw=(W-60)/vals.length;
  const bars = vals.map((v,i)=>{const h=(v/max)*(H-70);return `<rect x="${40+i*bw+3}" y="${H-30-h}" width="${bw-6}" height="${h}" fill="#4C72B0"/><text x="${40+i*bw+bw/2}" y="${H-14}" font-size="10" text-anchor="middle">${labels[i]}</text>`}).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="white"/><text x="${W/2}" y="20" font-size="14" text-anchor="middle" font-family="sans-serif">${title}</text><line x1="40" y1="${H-30}" x2="${W-20}" y2="${H-30}" stroke="#333"/>${bars}</svg>`;
};
const scatter = () => {
  const pts = [[12,310],[15,340],[18,395],[21,460],[24,520],[27,585],[30,640],[9,280],[6,250],[33,690]];
  const W=480,H=280; const sx=t=>40+(t/36)*(W-60), sy=v=>H-30-(v/720)*(H-70);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="white"/><text x="${W/2}" y="20" font-size="14" text-anchor="middle" font-family="sans-serif">Iced drink sales vs. temperature</text><line x1="40" y1="${H-30}" x2="${W-20}" y2="${H-30}" stroke="#333"/><line x1="40" y1="30" x2="40" y2="${H-30}" stroke="#333"/>${pts.map(([t,v])=>`<circle cx="${sx(t)}" cy="${sy(v)}" r="5" fill="#DD8452"/>`).join('')}<line x1="${sx(5)}" y1="${sy(5*18.9+138)}" x2="${sx(34)}" y2="${sy(34*18.9+138)}" stroke="#55A868" stroke-width="2"/><text x="${W-20}" y="${H-10}" font-size="10" text-anchor="end">temperature (°C)</text></svg>`;
};
const nb = { nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' } }, cells: [
  md('m1', '# Coffee Shop Sales 2025\n\nWe analyse one year of sales from our three coffee shops to find seasonal patterns and what drives iced-drink demand.'),
  code('c1', 'import pandas as pd\nimport numpy as np\nimport matplotlib.pyplot as plt\nfrom sklearn.linear_model import LinearRegression'),
  md('m2', '## Loading the data\n\nTransactions are exported daily from the point-of-sale system.'),
  code('c2', "sales = pd.read_csv('sales_2025.csv', parse_dates=['date'])\nweather = pd.read_csv('weather_2025.csv', parse_dates=['date'])\nprint(sales.shape, weather.shape)", [text('(48213, 7) (365, 3)\n')]),
  code('c3', "# drop refunds and test transactions\nsales = sales[(sales['amount'] > 0) & (sales['store'] != 'TEST')]\nsales['month'] = sales['date'].dt.month\nsales.head()", [data({ 'text/html': '<table><thead><tr><th>date</th><th>store</th><th>product</th><th>amount</th><th>month</th></tr></thead><tbody><tr><td>2025-01-01</td><td>Center</td><td>Latte</td><td>4.20</td><td>1</td></tr><tr><td>2025-01-01</td><td>Station</td><td>Espresso</td><td>2.60</td><td>1</td></tr><tr><td>2025-01-01</td><td>Campus</td><td>Iced latte</td><td>4.80</td><td>1</td></tr></tbody></table>', 'text/plain': 'date store product amount month ...' })]),
  md('m3', '## Seasonality\n\nMonthly revenue across all stores.'),
  code('c4', "monthly = sales.groupby('month')['amount'].sum() / 1000\nmonthly.plot(kind='bar', title='Monthly revenue (k€)')\nplt.show()", [data({ 'image/svg+xml': bar(revenue, months, 'Monthly revenue (k€)'), 'text/plain': '<Figure>' })]),
  code('c5', "peak = monthly.idxmax()\nprint(f'Peak month: {peak}, revenue {monthly.max():.1f}k, {monthly.max()/monthly.min():.2f}x the lowest month')", [text('Peak month: 7, revenue 13.6k, 1.72x the lowest month\n')]),
  md('m4', '## What drives iced drinks?\n\nWe join daily iced-drink sales with the daily maximum temperature.'),
  code('c6', "iced = sales[sales['product'].str.startswith('Iced')]\ndaily = iced.groupby('date')['amount'].sum().reset_index()\ndaily = daily.merge(weather, on='date')", []),
  code('c7', "model = LinearRegression()\nX = daily[['temp_max']]\ny = daily['amount']\nmodel.fit(X, y)\nprint(f'slope={model.coef_[0]:.1f} €/°C, R²={model.score(X, y):.2f}')", [text('slope=18.9 €/°C, R²=0.81\n')]),
  code('c8', "plt.scatter(daily['temp_max'], daily['amount'])\nplt.plot(X, model.predict(X), color='green')\nplt.title('Iced drink sales vs. temperature')\nplt.show()", [data({ 'image/svg+xml': scatter(), 'text/plain': '<Figure>' })]),
  md('m5', '## Conclusions\n\n- Revenue peaks in July and is lowest in February.\n- Every extra degree adds about €19 of iced-drink sales per day.\n- Stock iced-drink supplies using the weather forecast.'),
]};
writeFileSync(new URL('../samples/coffee_sales.ipynb', import.meta.url), JSON.stringify(nb, null, 1));
