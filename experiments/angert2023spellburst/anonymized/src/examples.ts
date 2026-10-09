// Starting points for P1 (r1_1). Users can also paste any Vega-Lite spec.
const schema = 'https://vega.github.io/schema/vega-lite/v5.json';
export const EXAMPLES: { name: string; spec: object }[] = [
  {
    name: 'Cars: horsepower vs. mileage',
    spec: {
      $schema: schema,
      data: { url: 'data/cars.json' },
      mark: 'point',
      encoding: {
        x: { field: 'Horsepower', type: 'quantitative' },
        y: { field: 'Miles_per_Gallon', type: 'quantitative' },
        color: { field: 'Origin', type: 'nominal' },
      },
    },
  },
  {
    name: 'Seattle weather by month',
    spec: {
      $schema: schema,
      data: { url: 'data/seattle-weather.csv' },
      mark: 'bar',
      encoding: {
        x: { timeUnit: 'month', field: 'date', type: 'ordinal', title: 'Month' },
        y: { aggregate: 'count', type: 'quantitative' },
        color: { field: 'weather', type: 'nominal' },
      },
    },
  },
  {
    name: 'Stock prices over time',
    spec: {
      $schema: schema,
      data: { url: 'data/stocks.csv' },
      mark: 'line',
      encoding: {
        x: { field: 'date', type: 'temporal' },
        y: { field: 'price', type: 'quantitative' },
        color: { field: 'symbol', type: 'nominal' },
      },
    },
  },
  {
    name: 'Movie ratings histogram',
    spec: {
      $schema: schema,
      data: { url: 'data/movies.json' },
      mark: 'bar',
      encoding: {
        x: { field: 'IMDB Rating', type: 'quantitative', bin: { maxbins: 20 } },
        y: { aggregate: 'count', type: 'quantitative' },
      },
    },
  },
  {
    name: 'Penguins: flipper vs. body mass',
    spec: {
      $schema: schema,
      data: { url: 'data/penguins.json' },
      mark: { type: 'circle', size: 60, opacity: 0.7 },
      encoding: {
        x: { field: 'Flipper Length (mm)', type: 'quantitative', scale: { zero: false } },
        y: { field: 'Body Mass (g)', type: 'quantitative', scale: { zero: false } },
        color: { field: 'Species', type: 'nominal' },
      },
    },
  },
];
