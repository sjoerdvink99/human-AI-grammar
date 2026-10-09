// Shared by the D3 charts (browser) and the report (server) so colors match.
export const PALETTE = ['#4E79A7', '#F28E2B', '#59A14F', '#E15759', '#76B7B2', '#EDC948', '#B07AA1', '#FF9DA7', '#9C755F'];
export const NA_COLOR = '#C9CDD3';
export function colorFor(values, value) {
  if (value === 'n/a') return NA_COLOR;
  const i = values.filter(v => v !== 'n/a').indexOf(value);
  return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
}
