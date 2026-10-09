import express from 'express';
import type { Server } from 'node:http';
import { JSDOM } from 'jsdom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sitesRouter } from '../server/sites.ts';
import { AnomalyDetector, categorize, shape } from '../src/lib/anomaly.ts';
import { programToString } from '../src/lib/dsl.ts';
import { execute, type Driver } from '../src/lib/interpreter.ts';
import { extract, demoTable } from '../src/lib/recorder.ts';
import { matchElements } from '../src/lib/resolve.ts';
import { synthesize } from '../src/lib/synthesizer.ts';
import { TableBuilder } from '../src/lib/table.ts';
import { explain, explanationText } from '../src/lib/translator.ts';
import type { EnterSource, InputData, TraceRow, ActionType } from '../src/lib/types.ts';
import { parseCsv } from '../src/lib/csv.ts';

let server: Server;
let origin = '';

beforeAll(async () => {
  const app = express().use(sitesRouter());
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  const addr = server.address();
  origin = `http://localhost:${typeof addr === 'object' && addr ? addr.port : 0}`;
});
afterAll(() => server.close());

/** A jsdom browser that follows links and GET forms, standing in for the iframe. */
class JsdomDriver implements Driver {
  dom!: JSDOM;
  history: string[] = [];
  doc() { return this.dom.window.document; }
  url() { return this.dom.window.location.href; }
  async load(url: string) {
    const html = await (await fetch(url)).text();
    this.dom = new JSDOM(html, { url });
  }
  async goto(url: string) { if (this.dom) this.history.push(this.url()); await this.load(url); }
  async click(el: Element) {
    const a = el.closest('a');
    if (a) return this.goto(new URL(a.getAttribute('href')!, this.url()).href);
    const form = el.closest('form');
    if (form && el.tagName === 'BUTTON') {
      const q = new URLSearchParams();
      form.querySelectorAll('input').forEach((i) => q.set(i.name, i.value));
      return this.goto(new URL(form.getAttribute('action')!, this.url()).href + '?' + q);
    }
  }
  async back() { const u = this.history.pop(); if (u) await this.load(u); }
  enter(el: Element, text: string) { (el as HTMLInputElement).value = text; }
}

async function demo(d: JsdomDriver, type: ActionType, xpath?: string, source?: EnterSource, input: InputData | null = null): Promise<TraceRow> {
  const el = xpath ? (d.doc().evaluate(xpath, d.doc(), null, 9, null).singleNodeValue as Element) : undefined;
  if (xpath) expect(el, xpath).toBeTruthy();
  const row = extract({ type, url: d.url(), element: el, source }, input);
  if (type === 'click' && el) await d.click(el);
  if (type === 'enter' && el) d.enter(el, row.value ?? '');
  if (type === 'goBack') await d.back();
  return row;
}

async function runAll(program: ReturnType<typeof synthesize>, input: InputData | null = null) {
  const d = new JsdomDriver();
  const out = new TableBuilder();
  const det = new AnomalyDetector(program);
  for await (const r of execute(program, d, input, out)) det.observe(r);
  det.checkTable(out.table());
  return { table: out.table(), alerts: det.list() };
}

const LI = (i: number) => `/html/body/main/ul/li[${i}]`;

describe('process 1 + 5 + 6 on the paginated catalogue', () => {
  it('synthesizes a paginated nested loop and runs it across all pages', async () => {
    const d = new JsdomDriver();
    await d.goto(`${origin}/sites/books`);
    const trace: TraceRow[] = [await demo(d, 'goto')];
    for (const i of [1, 2]) {
      trace.push(await demo(d, 'scrape', `${LI(i)}/h3/a`));
      trace.push(await demo(d, 'scrape', `${LI(i)}/span[1]`));
    }
    trace.push(await demo(d, 'click', '/html/body/main/div[1]/a'));
    for (const i of [1, 2]) {
      trace.push(await demo(d, 'scrape', `${LI(i)}/h3/a`));
      trace.push(await demo(d, 'scrape', `${LI(i)}/span[1]`));
    }
    const program = synthesize(trace);
    const text = programToString(program);
    expect(text).toContain('paginate(next = /html[1]/body[1]/main[1]/div[1]/a[1])');
    expect(text).toContain('foreach book in /html[1]/body[1]/main[1]/ul[1]/li from 1');
    expect(text).toContain('scrape(book/h3[1]/a[1]) -> "title"');
    const expl = explanationText(explain(program));
    expect(expl).toContain('For each book on the page do the following:');
    expect(expl).toContain('Scrape the text of the title of this book');

    const demoData = demoTable(trace, program);
    expect(demoData.columns).toEqual(['title', 'author']);
    expect(demoData.rows).toHaveLength(4);

    const { table, alerts } = await runAll(program);
    expect(table.rows).toHaveLength(16);
    expect(table.rows[15]).toEqual({ title: 'Bright Corridor', author: 'Vera Novak' });
    expect(alerts).toEqual([]);
  });

  it('detects empty values and inconsistent formats when scraping prices', async () => {
    const d = new JsdomDriver();
    await d.goto(`${origin}/sites/books`);
    const trace: TraceRow[] = [await demo(d, 'goto')];
    for (const i of [1, 2]) trace.push(await demo(d, 'scrape', `${LI(i)}/span[2]`));
    trace.push(await demo(d, 'click', '/html/body/main/div[1]/a'));
    for (const i of [1, 2]) trace.push(await demo(d, 'scrape', `${LI(i)}/span[2]`));
    const program = synthesize(trace);
    const { table, alerts } = await runAll(program);
    expect(table.rows).toHaveLength(16);
    const kinds = alerts.map((a) => a.kind).sort();
    expect(kinds).toContain('empty-value');
    expect(kinds).toContain('inconsistent-format');
    const fmt = alerts.find((a) => a.kind === 'inconsistent-format')!;
    expect(fmt.message).toContain('3.8 stars');
    expect(fmt.message).toContain('EUR 11,50');
    expect(fmt.traceIds?.length).toBe(4);
  });

  it('generalizes click-into-detail-and-back loops', async () => {
    const d = new JsdomDriver();
    await d.goto(`${origin}/sites/books`);
    const trace: TraceRow[] = [await demo(d, 'goto')];
    for (const i of [1, 2]) {
      trace.push(await demo(d, 'click', `${LI(i)}/h3/a`));
      trace.push(await demo(d, 'scrape', '/html/body/main/dl/dd[3]'));
      trace.push(await demo(d, 'goBack'));
    }
    const program = synthesize(trace);
    expect(programToString(program)).toMatch(/foreach book in .*\{\n\s+click\(book\/h3\[1\]\/a\[1\]\)\n\s+scrape\(\/html.*dd\[3\]\) -> "isbn"\n\s+goBack\(\)/);
    const { table } = await runAll(program);
    expect(table.rows).toHaveLength(6);
  });
});

describe('data-driven form filling', () => {
  it('folds demonstrations over input rows into a foreachRow loop', async () => {
    const input = parseCsv('last_name\nSmith\nGarcia\nPatel\nZed\n', 'names.csv');
    const d = new JsdomDriver();
    await d.goto(`${origin}/sites/people`);
    const trace: TraceRow[] = [await demo(d, 'goto')];
    for (const row of [0, 1]) {
      trace.push(await demo(d, 'enter', '/html/body/main/form/input', { type: 'column', column: 'last_name', row }, input));
      trace.push(await demo(d, 'click', '/html/body/main/form/button'));
      const rows = '/html/body/main/section/table/tbody/tr';
      trace.push(await demo(d, 'scrape', `${rows}[1]/td[1]`));
      trace.push(await demo(d, 'scrape', `${rows}[2]/td[1]`));
    }
    const program = synthesize(trace);
    const text = programToString(program);
    expect(text).toContain('foreachRow row in input from 0');
    expect(text).toContain('enter(/html[1]/body[1]/main[1]/form[1]/input[1], row["last_name"])');
    expect(text).toContain('foreach person in');
    const { table, alerts } = await runAll(program, input);
    expect(table.columns).toEqual(['last_name (input)', 'name']);
    expect(table.rows.map((r) => r.name)).toEqual(['Alice Smith', 'Brian Smith', 'Carla Garcia', 'Diego Garcia', 'Ivy Patel', 'Jon Patel', undefined]);
    expect(table.rows[1]!['last_name (input)']).toBe('Smith');
    expect(alerts.some((a) => a.kind === 'missing-element')).toBe(false);
  });
});

describe('process 2 matching', () => {
  it('matches a loop-relative entity to every instance on the page', async () => {
    const d = new JsdomDriver();
    await d.goto(`${origin}/sites/books`);
    const trace = [await demo(d, 'goto'), await demo(d, 'scrape', `${LI(1)}/h3/a`), await demo(d, 'scrape', `${LI(2)}/h3/a`)];
    const lines = explain(synthesize(trace));
    const seg = lines.flatMap((l) => l.segments).find((s) => typeof s !== 'string' && s.entity.label === 'title');
    if (!seg || typeof seg === 'string') throw new Error('no entity');
    expect(matchElements(d.doc(), seg.entity.sel, seg.entity.scopes)).toHaveLength(6);
  });
});

describe('anomaly helpers', () => {
  it('categorizes and shapes values', () => {
    expect(categorize('$12.99')).toBe('currency');
    expect(categorize('EUR 11,50')).toBe('currency');
    expect(shape('$12.99')).not.toBe(shape('EUR 11,50'));
    expect(categorize('(503) 555-0142')).toBe('phone');
    expect(categorize('Alice Smith')).toBe('text');
  });
});
