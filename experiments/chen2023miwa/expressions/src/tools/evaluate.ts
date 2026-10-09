// Process 6 — tool_5 evaluate: script + webpage + scraped_data_2 -> alerts
import type { Alert, DataTable, Script } from '../types';
import { absoluteSelector } from './selectors';
import { walk } from './synthesize';

function countOn(doc: Document | null, sel: string): number | null {
  if (!doc) return null;
  try {
    return doc.querySelectorAll(sel).length;
  } catch {
    return 0;
  }
}

export function evaluateRun(script: Script, doc: Document | null, data: DataTable): Alert[] {
  const alerts: Alert[] = [];
  const fields: { field: string; selector: string }[] = [];
  const collections: string[] = [];
  walk(script, (s, _d, parents) => {
    if (s.kind === 'scrape') {
      const loop = [...parents].reverse().find((p) => p.kind === 'forEachElement');
      const abs = loop && loop.kind === 'forEachElement' ? absoluteSelector(loop.collection, s.selector) : s.selector;
      fields.push({ field: s.field, selector: abs });
    }
    if (s.kind === 'forEachElement') collections.push(s.collection);
  });

  if (!data.rows.length) {
    alerts.push({ level: 'error', message: 'The run produced no rows.' });
    for (const c of collections) {
      const n = countOn(doc, c);
      if (n === 0)
        alerts.push({
          level: 'error',
          selector: c,
          message: `The repeated elements “${c}” match nothing on the current page — the website’s layout may have changed. Re-demonstrate or edit the selector in the trace.`,
        });
    }
  }

  for (const { field, selector } of fields) {
    if (!data.rows.length) break;
    const empty = data.rows.filter((r) => !(r[field] ?? '').trim()).length;
    if (empty === data.rows.length) {
      const n = countOn(doc, selector);
      alerts.push({
        level: 'error',
        selector,
        message:
          `Column “${field}” is empty in every row.` +
          (n === 0 ? ` Its selector “${selector}” matches nothing on the current page — the page structure may have changed.` : ''),
      });
    } else if (empty > 0) {
      alerts.push({
        level: 'warning',
        selector,
        message: `Column “${field}” is empty in ${empty} of ${data.rows.length} rows; some items may be structured differently.`,
      });
    }
  }

  const seen = new Map<string, number>();
  for (const r of data.rows) {
    const k = JSON.stringify(data.columns.map((c) => r[c] ?? ''));
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  const dups = [...seen.values()].filter((v) => v > 1).reduce((a, v) => a + v - 1, 0);
  if (dups) alerts.push({ level: 'warning', message: `${dups} duplicate row(s) in the output — a page may have been scraped twice.` });

  if (!alerts.length) alerts.push({ level: 'info', message: `No problems detected: ${data.rows.length} rows, all columns filled.` });
  return alerts;
}
