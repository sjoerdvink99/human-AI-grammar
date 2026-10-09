export const EXAMPLE = {
  question: 'My monthly sales chart is a mess: the months are in alphabetical order and the two regions are stacked, but I want them side by side so I can compare North and South for each month. Months should be in calendar order.',
  spec: JSON.stringify({
    $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
    data: {
      values: [
        { month: 'Jan', region: 'North', sales: 120 }, { month: 'Jan', region: 'South', sales: 90 },
        { month: 'Feb', region: 'North', sales: 140 }, { month: 'Feb', region: 'South', sales: 110 },
        { month: 'Mar', region: 'North', sales: 100 }, { month: 'Mar', region: 'South', sales: 150 },
        { month: 'Apr', region: 'North', sales: 170 }, { month: 'Apr', region: 'South', sales: 130 },
        { month: 'May', region: 'North', sales: 160 }, { month: 'May', region: 'South', sales: 175 },
        { month: 'Jun', region: 'North', sales: 190 }, { month: 'Jun', region: 'South', sales: 160 },
      ],
    },
    mark: 'bar',
    encoding: {
      x: { field: 'month', type: 'nominal' },
      y: { field: 'sales', type: 'quantitative' },
      color: { field: 'region', type: 'nominal' },
    },
  }, null, 2),
};
