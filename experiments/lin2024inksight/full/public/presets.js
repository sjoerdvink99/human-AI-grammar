// Example chart_spec records (stand-ins for charts an analyst created in a notebook).

function seeded(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

const quarters = ['Q1', 'Q2', 'Q3', 'Q4'];
const products = { Laptops: [120, 135, 128, 190], Tablets: [80, 72, 95, 110], Phones: [150, 160, 155, 210] };
const salesData = [];
for (const q of quarters) for (const [p, v] of Object.entries(products)) salesData.push({ quarter: q, product: p, revenue: v[quarters.indexOf(q)] });

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const temps = {
  Oslo: [-4, -4, 0, 5, 11, 15, 17, 16, 11, 6, 1, -3],
  Madrid: [6, 8, 11, 13, 17, 23, 26, 26, 21, 15, 10, 7],
  Singapore: [27, 27, 28, 28, 29, 29, 28, 28, 28, 28, 27, 27],
};
const tempData = [];
for (const [city, vals] of Object.entries(temps)) vals.forEach((t, i) => tempData.push({ month: months[i], city, temperature: t }));

const rand = seeded(42);
const origins = ['Europe', 'Japan', 'USA'];
const carData = [];
for (let i = 0; i < 45; i++) {
  const origin = origins[i % 3];
  const hp = Math.round((origin === 'USA' ? 110 : 75) + rand() * (origin === 'USA' ? 110 : 70));
  const mpg = Math.round((48 - hp * 0.14 + (rand() - 0.5) * 8) * 10) / 10;
  carData.push({ model: `${origin.slice(0, 2).toUpperCase()}-${100 + i}`, origin, horsepower: hp, mpg });
}

const countries = [
  ['China', 1412], ['India', 1408], ['USA', 332], ['Indonesia', 274], ['Pakistan', 231],
  ['Brazil', 214], ['Nigeria', 213], ['Bangladesh', 169], ['Russia', 144], ['Mexico', 127],
];

export const PRESETS = {
  'Grouped bar — revenue by quarter and product': {
    title: 'Revenue by quarter (k$)',
    mark: 'bar',
    data: salesData,
    encoding: { x: { field: 'quarter', type: 'ordinal' }, y: { field: 'revenue', type: 'quantitative' }, color: { field: 'product' } },
  },
  'Multi-series line — monthly temperature': {
    title: 'Average monthly temperature (°C)',
    mark: 'line',
    data: tempData,
    encoding: { x: { field: 'month', type: 'ordinal' }, y: { field: 'temperature', type: 'quantitative' }, color: { field: 'city' } },
  },
  'Scatter — horsepower vs. mpg': {
    title: 'Cars: horsepower vs. fuel economy',
    mark: 'point',
    data: carData,
    encoding: {
      x: { field: 'horsepower', type: 'quantitative' }, y: { field: 'mpg', type: 'quantitative' },
      color: { field: 'origin' }, label: { field: 'model' },
    },
  },
  'Bar — population by country': {
    title: 'Population 2021 (millions)',
    mark: 'bar',
    data: countries.map(([country, population]) => ({ country, population })),
    encoding: { x: { field: 'country', type: 'nominal' }, y: { field: 'population', type: 'quantitative' } },
  },
};

/** Render a chart_spec as the code a notebook cell would contain. */
export function specToCode(spec) {
  return JSON.stringify(spec, (k, v) => v, 2).replace(/\{\n\s+("[^"]+": [^,{}\n]+,?\n\s+)+\}/g, (m) =>
    m.replace(/\n\s+/g, ' ').replace(/ \}$/, ' }'),
  );
}
