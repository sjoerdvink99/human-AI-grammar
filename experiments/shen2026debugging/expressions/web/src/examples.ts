// Example problems to start process 1 quickly.
export const EXAMPLES: { name: string; question: string; spec: string }[] = [
  {
    name: 'Bars not sorted, wrong type',
    question:
      'My bar chart should show total sales per region sorted from highest to lowest, but the bars are in alphabetical order and the y axis looks weird. What is wrong?',
    spec: JSON.stringify(
      {
        $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
        data: {
          values: [
            { region: 'North', sales: '120' },
            { region: 'South', sales: '340' },
            { region: 'East', sales: '90' },
            { region: 'West', sales: '210' },
            { region: 'North', sales: '60' },
            { region: 'West', sales: '30' },
          ],
        },
        mark: 'bar',
        encoding: {
          x: { field: 'region', type: 'nominal' },
          y: { field: 'sales', type: 'nominal' },
        },
      },
      null,
      2,
    ),
  },
  {
    name: 'Line chart zig-zags',
    question:
      'I want one line per car origin showing average horsepower over the years, but I get a weird zig-zag line with vertical spikes.',
    spec: JSON.stringify(
      {
        $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
        data: { url: 'data/cars.json' },
        mark: 'line',
        encoding: {
          x: { field: 'Year', type: 'temporal' },
          y: { field: 'Horsepower', type: 'quantitative' },
        },
      },
      null,
      2,
    ),
  },
  {
    name: 'Invalid type & misspelled field',
    question: 'Why does my scatterplot of weight vs mpg not render at all?',
    spec: JSON.stringify(
      {
        $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
        data: { url: 'data/cars.json' },
        mark: 'point',
        encoding: {
          x: { field: 'Weight_In_lbs', type: 'quantitativ' },
          y: { field: 'Miles_per_Gallon', type: 'quantitative' },
        },
      },
      null,
      2,
    ),
  },
];
