// tool_3 modify: r10_1 + r11_1 (raw model code) -> r10_2 + r11_2 (sanitized, normalized)
import type { WidgetBundle, WidgetDecl } from '../../shared/types.js';

const FORBIDDEN = /\b(require|import|process|globalThis|global|eval|Function|fetch|XMLHttpRequest|setTimeout|setInterval|while\s*\(\s*true\s*\))\b/;

function stripFences(code: string): string {
  const m = code.match(/```(?:js|javascript)?\s*([\s\S]*?)```/);
  return (m ? m[1] : code).trim();
}

function slug(s: string, i: number): string {
  const v = String(s || `w${i}`).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  return v || `w${i}`;
}

export function sanitizeWidgets(rawWidgets: unknown, rawHandler: string): WidgetBundle {
  const notes: string[] = [];
  const list = Array.isArray(rawWidgets) ? rawWidgets : [];
  if (!Array.isArray(rawWidgets)) notes.push('Widget declarations were not a list; ignored.');
  const ids = new Set<string>();
  const widgets: WidgetDecl[] = [];
  list.slice(0, 8).forEach((w: Record<string, unknown>, i: number) => {
    if (!w || typeof w !== 'object') return;
    let id = slug(String(w.id ?? w.label ?? ''), i);
    while (ids.has(id)) id = `${id}_${i}`;
    const label = String(w.label ?? id);
    const type = String(w.type ?? '');
    switch (type) {
      case 'slider': {
        let min = Number(w.min ?? 0);
        let max = Number(w.max ?? 100);
        if (!Number.isFinite(min)) min = 0;
        if (!Number.isFinite(max) || max <= min) { max = min + 100; notes.push(`${id}: fixed slider range.`); }
        let step = Number(w.step ?? (max - min) / 100);
        if (!Number.isFinite(step) || step <= 0) step = (max - min) / 100;
        let def = Number(w.default ?? min);
        if (!Number.isFinite(def)) def = min;
        if (def < min || def > max) { def = Math.min(max, Math.max(min, def)); notes.push(`${id}: clamped default.`); }
        widgets.push({ id, type, label, min, max, step, default: def });
        break;
      }
      case 'select': {
        const options = Array.isArray(w.options) ? (w.options.filter((o) => typeof o === 'string' || typeof o === 'number') as (string | number)[]) : [];
        if (!options.length) { notes.push(`${id}: select without options dropped.`); return; }
        const def = options.includes(w.default as string) ? (w.default as string | number) : options[0];
        widgets.push({ id, type, label, options, default: def });
        break;
      }
      case 'color': {
        const def = typeof w.default === 'string' && /^#[0-9a-f]{3,8}$/i.test(w.default) ? w.default : '#4c78a8';
        widgets.push({ id, type, label, default: def });
        break;
      }
      case 'checkbox':
      case 'toggle':
        widgets.push({ id, type: 'checkbox', label, default: Boolean(w.default) });
        break;
      case 'text':
        widgets.push({ id, type: 'text', label, default: String(w.default ?? '') });
        break;
      default:
        notes.push(`${id}: unknown widget type "${type}" dropped.`);
        return;
    }
    ids.add(id);
  });

  let handler = stripFences(String(rawHandler ?? ''));
  if (FORBIDDEN.test(handler)) {
    notes.push('Handler used a forbidden identifier; replaced with a no-op.');
    handler = 'function handler(spec, values, data) { return { spec }; }';
  }
  if (!/function\s+handler\s*\(/.test(handler)) {
    if (/^\s*\(?\s*spec\b.*=>/.test(handler)) handler = `const handler = ${handler};`;
    else handler = `function handler(spec, values, data) {\n${handler}\n}`;
    notes.push('Wrapped handler code into function handler(spec, values, data).');
  }
  return { widgets, handler, raw: { widgets: rawWidgets, handler: rawHandler }, sanitizeNotes: notes };
}
