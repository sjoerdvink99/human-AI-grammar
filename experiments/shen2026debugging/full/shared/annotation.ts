import type { Annotation } from './types.ts';

/** Text description of an annotation (instruction spatial) for a language model. */
export function describeAnnotation(a: Annotation | null): string {
  if (!a || a.shapes.length === 0) return '(no sketch)';
  const lines = [`Chart plot area is ${a.width}x${a.height} px, origin top-left. x scale: ${a.scales?.x ?? 'unknown'}, y scale: ${a.scales?.y ?? 'unknown'}.`];
  a.shapes.forEach((s, i) => {
    const xs = s.points.map((p) => p.x), ys = s.points.map((p) => p.y);
    const box = `px box x ${Math.round(Math.min(...xs))}-${Math.round(Math.max(...xs))}, y ${Math.round(Math.min(...ys))}-${Math.round(Math.max(...ys))}`;
    const fmt = (v: unknown) => (typeof v === 'number' ? Number(v.toFixed(2)) : v);
    const data = s.dataPoints?.length
      ? ` data: ${s.dataPoints.map((d) => `(x=${JSON.stringify(fmt(d.x))}, y=${JSON.stringify(fmt(d.y))})`).join(' → ')}`
      : '';
    const kind = s.kind === 'pen' ? 'freehand stroke' : s.kind === 'rect' ? 'rectangle' : s.kind === 'arrow' ? 'arrow (from first to last point)' : `text note "${s.text ?? ''}"`;
    lines.push(`${i + 1}. ${kind} in ${s.color}; ${box};${data}`);
  });
  return lines.join('\n');
}
