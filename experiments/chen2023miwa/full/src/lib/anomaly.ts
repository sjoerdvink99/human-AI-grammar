// tool_5: heuristic data anomaly detector. Watches step results and the output table during a run
// and produces alerts: missing elements, duplicate scraping, empty values, inconsistent formats.
import type { Program, Stmt } from './dsl.ts';
import { selectorText, walk } from './dsl.ts';
import type { StepResult } from './interpreter.ts';
import type { Alert, DataTable } from './types.ts';

type Category = 'empty' | 'currency' | 'percent' | 'number' | 'date' | 'phone' | 'email' | 'url' | 'text';

export function categorize(v: string): Category {
  const s = v.trim();
  if (!s) return 'empty';
  if (/^([$€£¥]\s?|(USD|EUR|GBP)\s)[\d.,]+$|^[\d.,]+\s?([$€£]|USD|EUR|GBP)$/i.test(s)) return 'currency';
  if (/^-?[\d.,]+\s?%$/.test(s)) return 'percent';
  if (/^-?\d[\d,]*(\.\d+)?$/.test(s)) return 'number';
  if (/^\d{4}-\d{1,2}-\d{1,2}$|^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(s)) return 'date';
  if (/^\+?[\d\s().-]{7,}$/.test(s) && /\d{3}/.test(s)) return 'phone';
  if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(s)) return 'email';
  if (/^https?:\/\//.test(s)) return 'url';
  return 'text';
}

/** Character-class shape: digits -> 9, letters -> a, runs collapsed. "$12.99" -> "$9.9". */
export function shape(v: string): string {
  return v.trim().replace(/\d+/g, '9').replace(/[A-Za-z]+/g, 'a');
}

const STRUCTURED: Category[] = ['currency', 'percent', 'number', 'date', 'phone'];

export class AnomalyDetector {
  private alerts = new Map<string, Alert>();
  private scraped = new Map<string, string>(); // url + xpath -> stmtId
  private stmts = new Map<string, Stmt>();

  constructor(program: Program) {
    walk(program.body, (s) => this.stmts.set(s.id, s));
    // duplicate scraping actions in the script itself
    const seen = new Map<string, string>();
    walk(program.body, (s, parents) => {
      if (s.kind !== 'scrape') return;
      const key = parents.map((p) => p.id).join('/') + '|' + selectorText(s.sel);
      const prev = seen.get(key);
      if (prev) this.add({ key: `dup-stmt:${s.id}`, kind: 'duplicate-scrape', stmtId: s.id, message: `Statement ${s.id} scrapes the same element as ${prev} (${selectorText(s.sel)}). The demonstration may contain a repeated scrape action.` });
      else seen.set(key, s.id);
    });
  }

  private add(a: Omit<Alert, 'traceIds'>): void {
    if (this.alerts.has(a.key)) return;
    this.alerts.set(a.key, { ...a, traceIds: a.stmtId ? this.stmts.get(a.stmtId)?.traceIds : undefined });
  }

  observe(r: StepResult): void {
    const where = `on ${r.url.replace(/^https?:\/\/[^/]+/, '')}`;
    if (!r.ok && r.error === 'element not found') {
      this.add({ key: `missing:${r.stmtId}`, kind: 'missing-element', stmtId: r.stmtId, message: `Statement ${r.stmtId} (${r.op}) could not find its element ${where} (${r.xpath}). The page structure may differ from the demonstration.` });
    }
    if (r.op === 'scrape' && r.ok) {
      if (!r.value) this.add({ key: `empty:${r.stmtId}`, kind: 'empty-value', stmtId: r.stmtId, message: `Statement ${r.stmtId} scraped an empty value into “${r.column}” ${where} (${r.xpath}).` });
      const k = `${r.url}|${r.xpath}`;
      const prev = this.scraped.get(k);
      if (prev) this.add({ key: `dup:${r.stmtId}:${prev}`, kind: 'duplicate-scrape', stmtId: r.stmtId, message: `Statement ${r.stmtId} scraped an element that ${prev === r.stmtId ? 'it already scraped' : `statement ${prev} already scraped`} ${where} (${r.xpath}). Values may be duplicated.` });
      else this.scraped.set(k, r.stmtId);
    }
  }

  checkTable(t: DataTable): void {
    for (const col of t.columns) {
      const scrapeStmt = [...this.stmts.values()].find((s) => s.kind === 'scrape' && s.column === col);
      const values = t.rows.map((r, i) => ({ v: r[col] ?? '', i })).filter((x) => x.v.trim() !== '');
      if (values.length < 3) continue;
      const groups = new Map<string, { v: string; i: number }[]>();
      for (const x of values) {
        const c = categorize(x.v);
        const key = STRUCTURED.includes(c) ? `${c}:${shape(x.v)}` : c;
        groups.set(key, [...(groups.get(key) ?? []), x]);
      }
      if (groups.size < 2) continue;
      const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
      const [domKey, dom] = sorted[0]!;
      if (dom.length / values.length < 0.6) continue;
      if (!STRUCTURED.includes(domKey.split(':')[0] as Category)) continue; // free text varies naturally
      const outliers = sorted.slice(1).flatMap(([, xs]) => xs);
      const shown = outliers.slice(0, 4).map((x) => `“${x.v}” (row ${x.i + 1})`).join(', ');
      this.alerts.delete(`format:${col}`); // refreshed as more rows arrive
      this.add({
        key: `format:${col}`,
        kind: 'inconsistent-format',
        stmtId: scrapeStmt?.id,
        message: `Column “${col}” mostly holds values like “${dom[0]!.v}”, but ${shown}${outliers.length > 4 ? ' and others' : ''} look different. An element may be missing on some items, or the data uses another format.`,
      });
    }
  }

  list(): Alert[] {
    return [...this.alerts.values()];
  }
}
