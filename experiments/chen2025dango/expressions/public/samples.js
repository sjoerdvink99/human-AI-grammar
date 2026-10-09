// Example input tables (tables_1) for trying the system without uploading data.
export const SAMPLE_TABLES = [
  {
    name: 'customers',
    columns: ['customer_id', 'full_name', 'country', 'signup_date'],
    rows: [
      [1, 'Smith, Anna', 'NL', '2023-01-14'],
      [2, 'Jones, Bart', 'DE', '2023-02-03'],
      [3, 'Kim, Chae', 'nl', '2023-02-20'],
      [4, 'Okafor, Dayo', 'US', '2023-03-11'],
      [5, 'Novak, Eva', null, '2023-04-01'],
      [6, 'Rossi, Fabio', 'IT', '2023-04-22'],
      [7, 'Jones, Bart', 'DE', '2023-02-03'],
    ],
  },
  {
    name: 'orders',
    columns: ['order_id', 'customer_id', 'product', 'quantity', 'unit_price', 'order_date'],
    rows: [
      [101, 1, 'Notebook', 3, 4.5, '2024-01-05'],
      [102, 2, 'Pen', 10, 1.2, '2024-01-06'],
      [103, 1, 'Backpack', 1, 39.0, '2024-01-09'],
      [104, 3, 'Notebook', 5, 4.5, '2024-01-12'],
      [105, 4, 'Lamp', 2, 22.0, '2024-01-15'],
      [106, 6, 'Pen', null, 1.2, '2024-01-18'],
      [107, 5, 'Backpack', 2, 39.0, '2024-01-20'],
      [108, 2, 'Lamp', 1, 22.0, '2024-01-21'],
      [109, 3, 'Pen', 4, 1.2, '2024-01-25'],
    ],
  },
];
