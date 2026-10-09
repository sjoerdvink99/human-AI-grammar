// nvBench-style single-table data–utterance–chart triplets over the bundled sample tables.
// (nvBench itself is not available offline; these are written in its explicit, fully specified style.)
// Charts are stored as step answers here and composed into Vega-Lite specs at load time.
import type { StepAnswers } from '../../shared/types.ts';

type Seed = { id: string; tableId: string; utterance: string; answers: StepAnswers };

const none = { by: 'none', order: 'ascending' } as const;
const byYDesc = { by: 'y', order: 'descending' } as const;
const byXAsc = { by: 'x', order: 'ascending' } as const;
const agg = (op: StepAnswers['aggregation']['op'], field: string | null, timeUnit: StepAnswers['aggregation']['timeUnit'] = null) => ({ op, field, timeUnit });

export const SEED_TRIPLETS: Seed[] = [
  { id: 'nv-01', tableId: 'sales', utterance: 'Show a bar chart of the total revenue for each region, sorted by total revenue in descending order.',
    answers: { columns: ['region', 'revenue'], filters: [], aggregation: agg('sum', 'revenue'), chartType: 'bar', encoding: { x: 'region', y: 'revenue', color: null }, sort: byYDesc } },
  { id: 'nv-02', tableId: 'sales', utterance: 'Draw a line chart showing the sum of units sold for each month of order date.',
    answers: { columns: ['order_date', 'units'], filters: [], aggregation: agg('sum', 'units', { field: 'order_date', unit: 'yearmonth' }), chartType: 'line', encoding: { x: 'order_date', y: 'units', color: null }, sort: none } },
  { id: 'nv-03', tableId: 'sales', utterance: 'Give me a pie chart of the number of orders for each product.',
    answers: { columns: ['product'], filters: [], aggregation: agg('count', '*'), chartType: 'arc', encoding: { x: 'product', y: '*', color: null }, sort: none } },
  { id: 'nv-04', tableId: 'sales', utterance: 'Show the average revenue for each product where the channel is Online, as a bar chart sorted by product name ascending.',
    answers: { columns: ['product', 'revenue'], filters: [{ column: 'channel', op: '==', value: 'Online' }], aggregation: agg('mean', 'revenue'), chartType: 'bar', encoding: { x: 'product', y: 'revenue', color: null }, sort: byXAsc } },
  { id: 'nv-05', tableId: 'sales', utterance: 'Plot a scatter chart of units versus revenue for orders of Laptop.',
    answers: { columns: ['units', 'revenue'], filters: [{ column: 'product', op: '==', value: 'Laptop' }], aggregation: agg('none', null), chartType: 'point', encoding: { x: 'units', y: 'revenue', color: null }, sort: none } },
  { id: 'nv-06', tableId: 'sales', utterance: 'Show a stacked bar chart of the total revenue for each region, colored by channel.',
    answers: { columns: ['region', 'revenue', 'channel'], filters: [], aggregation: agg('sum', 'revenue'), chartType: 'bar', encoding: { x: 'region', y: 'revenue', color: 'channel' }, sort: none } },
  { id: 'nv-07', tableId: 'sales', utterance: 'Draw a line chart of the total revenue per year of order date for each product.',
    answers: { columns: ['order_date', 'revenue', 'product'], filters: [], aggregation: agg('sum', 'revenue', { field: 'order_date', unit: 'year' }), chartType: 'line', encoding: { x: 'order_date', y: 'revenue', color: 'product' }, sort: none } },
  { id: 'nv-08', tableId: 'sales', utterance: 'Show the number of orders in each region where units is greater than 10, in a bar chart sorted by the count descending.',
    answers: { columns: ['region'], filters: [{ column: 'units', op: '>', value: 10 }], aggregation: agg('count', '*'), chartType: 'bar', encoding: { x: 'region', y: '*', color: null }, sort: byYDesc } },
  { id: 'nv-09', tableId: 'sales', utterance: 'Show an area chart of the total revenue for each month of order date for orders after 2024-01-01.',
    answers: { columns: ['order_date', 'revenue'], filters: [{ column: 'order_date', op: '>=', value: '2024-01-01' }], aggregation: agg('sum', 'revenue', { field: 'order_date', unit: 'yearmonth' }), chartType: 'area', encoding: { x: 'order_date', y: 'revenue', color: null }, sort: none } },
  { id: 'nv-10', tableId: 'employees', utterance: 'Show a bar chart of the average salary for each department, sorted by average salary descending.',
    answers: { columns: ['department', 'salary'], filters: [], aggregation: agg('mean', 'salary'), chartType: 'bar', encoding: { x: 'department', y: 'salary', color: null }, sort: byYDesc } },
  { id: 'nv-11', tableId: 'employees', utterance: 'Draw a scatter plot of age versus salary, colored by department.',
    answers: { columns: ['age', 'salary', 'department'], filters: [], aggregation: agg('none', null), chartType: 'point', encoding: { x: 'age', y: 'salary', color: 'department' }, sort: none } },
  { id: 'nv-12', tableId: 'employees', utterance: 'Give a pie chart showing the number of employees in each department.',
    answers: { columns: ['department'], filters: [], aggregation: agg('count', '*'), chartType: 'arc', encoding: { x: 'department', y: '*', color: null }, sort: none } },
  { id: 'nv-13', tableId: 'employees', utterance: 'Show the number of employees hired in each year as a line chart.',
    answers: { columns: ['hire_date'], filters: [], aggregation: agg('count', '*', { field: 'hire_date', unit: 'year' }), chartType: 'line', encoding: { x: 'hire_date', y: '*', color: null }, sort: none } },
  { id: 'nv-14', tableId: 'employees', utterance: 'Show the maximum salary for each department among female employees as a bar chart.',
    answers: { columns: ['department', 'salary'], filters: [{ column: 'gender', op: '==', value: 'Female' }], aggregation: agg('max', 'salary'), chartType: 'bar', encoding: { x: 'department', y: 'salary', color: null }, sort: none } },
  { id: 'nv-15', tableId: 'employees', utterance: 'Show a grouped bar chart of the average salary for each department and gender.',
    answers: { columns: ['department', 'salary', 'gender'], filters: [], aggregation: agg('mean', 'salary'), chartType: 'bar', encoding: { x: 'department', y: 'salary', color: 'gender' }, sort: none } },
  { id: 'nv-16', tableId: 'employees', utterance: 'Show the average performance score for each value of years at company in a line chart, ordered by years at company ascending.',
    answers: { columns: ['years_at_company', 'performance_score'], filters: [], aggregation: agg('mean', 'performance_score'), chartType: 'line', encoding: { x: 'years_at_company', y: 'performance_score', color: null }, sort: byXAsc } },
  { id: 'nv-17', tableId: 'employees', utterance: 'Show the count of employees in each department whose department is Engineering, Sales or Support, sorted by count descending.',
    answers: { columns: ['department'], filters: [{ column: 'department', op: 'in', value: ['Engineering', 'Sales', 'Support'] }], aggregation: agg('count', '*'), chartType: 'bar', encoding: { x: 'department', y: '*', color: null }, sort: byYDesc } },
  { id: 'nv-18', tableId: 'weather', utterance: 'Draw a line chart of the maximum temperature over date for each city.',
    answers: { columns: ['date', 'temp_max', 'city'], filters: [], aggregation: agg('none', null), chartType: 'line', encoding: { x: 'date', y: 'temp_max', color: 'city' }, sort: none } },
  { id: 'nv-19', tableId: 'weather', utterance: 'Show a bar chart of the total precipitation for each city, sorted by total precipitation descending.',
    answers: { columns: ['city', 'precipitation'], filters: [], aggregation: agg('sum', 'precipitation'), chartType: 'bar', encoding: { x: 'city', y: 'precipitation', color: null }, sort: byYDesc } },
  { id: 'nv-20', tableId: 'weather', utterance: 'Show the number of weeks for each weather condition in Seattle as a pie chart.',
    answers: { columns: ['condition'], filters: [{ column: 'city', op: '==', value: 'Seattle' }], aggregation: agg('count', '*'), chartType: 'arc', encoding: { x: 'condition', y: '*', color: null }, sort: none } },
  { id: 'nv-21', tableId: 'weather', utterance: 'Show the average maximum temperature for each month of date in Chicago as a bar chart.',
    answers: { columns: ['date', 'temp_max'], filters: [{ column: 'city', op: '==', value: 'Chicago' }], aggregation: agg('mean', 'temp_max', { field: 'date', unit: 'month' }), chartType: 'bar', encoding: { x: 'date', y: 'temp_max', color: null }, sort: none } },
  { id: 'nv-22', tableId: 'weather', utterance: 'Plot a scatter chart of the minimum temperature versus maximum temperature, colored by city.',
    answers: { columns: ['temp_min', 'temp_max', 'city'], filters: [], aggregation: agg('none', null), chartType: 'point', encoding: { x: 'temp_min', y: 'temp_max', color: 'city' }, sort: none } },
  { id: 'nv-23', tableId: 'weather', utterance: 'Show the count of weeks for each condition where precipitation is greater than 5, as a bar chart sorted by count descending.',
    answers: { columns: ['condition'], filters: [{ column: 'precipitation', op: '>', value: 5 }], aggregation: agg('count', '*'), chartType: 'bar', encoding: { x: 'condition', y: '*', color: null }, sort: byYDesc } },
  { id: 'nv-24', tableId: 'weather', utterance: 'Show the minimum of the minimum temperature for each city as a bar chart, sorted by city ascending.',
    answers: { columns: ['city', 'temp_min'], filters: [], aggregation: agg('min', 'temp_min'), chartType: 'bar', encoding: { x: 'city', y: 'temp_min', color: null }, sort: byXAsc } },
];
