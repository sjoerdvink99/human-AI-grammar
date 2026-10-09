// @ts-check
/** Shared colours for force feedback (bar and arrow). */
export const COLORS = {
  ok: '#3fb950',
  low: '#d29922',
  high: '#f85149',
  track: 'rgba(15,20,28,0.72)',
  line: '#e6edf3',
};

/** @param {number} deviation @param {number} tol */
export function deviationColor(deviation, tol) {
  if (Math.abs(deviation) <= tol) return COLORS.ok;
  return deviation < 0 ? COLORS.low : COLORS.high;
}
