import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import type { Action, TraceRow } from '../src/types';
import { extract } from '../src/tools/extract';
import { synthesizeScript } from '../src/tools/synthesize';
import { explainScript, explanationToText } from '../src/tools/explain';
import { scriptToText } from '../src/tools/scriptText';
import { runToCompletion, type Browser } from '../src/tools/execute';
import { evaluateRun } from '../src/tools/evaluate';
import { matchEntity } from '../src/tools/match';
import { pathSelector } from '../src/tools/selectors';

const BASE = 'http://site.test';
const books: Record<string, string[]> = {
  space: ['Orbit', 'Moons', 'Stars', 'Signals', 'Station', 'Rings'],
  garden: ['Quiet Garden', 'Roots'],
};

function pageHtml(q: string, p: number, layout = 1) {
  const all = books[q] ?? [];
  const items = all.slice((p - 1) * 4, p * 4);
  const list =
    layout === 1
      ? `<ul class="results">${items.map((t, i) => `<li class="book"><h3 class="title">${t}</h3><div class="meta"><span class="author">A${i}</span><span class="price">$${i}</span></div></li>`).join('')}</ul>`
      : `<div class="grid">${items.map((t) => `<div class="card"><h2>${t}</h2></div>`).join('')}</div>`;
  const next = p * 4 < all.length ? `<a class="next" href="/search?q=${q}&page=${p + 1}">Next</a>` : '';
  return `<html><body><header><form class="search-form" action="/search"><input name="q"><button type="submit" class="search-button">Go</button></form></header><main><h1>R</h1>${list}<nav>${next}</nav></main></body></html>`;
}

function fakeBrowser(layout = 1): Browser & { dom: JSDOM } {
  let dom = new JSDOM(pageHtml('', 1), { url: BASE + '/' });
  const b = {
    get dom() {
      return dom;
    },
    doc: () => dom.window.document,
    url: () => dom.window.location.href,
    async load(u: string) {
      const url = new URL(u, BASE);
      dom = new JSDOM(pageHtml(url.searchParams.get('q') ?? '', Number(url.searchParams.get('page') ?? 1), layout), { url: url.href });
    },
  };
  return b as any;
}

/** Demonstration recorded against the fake site: search, scrape 2 items on page 1 and 2, paginate. */
async function demonstrate(): Promise<Action[]> {
  const b = fakeBrowser();
  const acts: Action[] = [];
  let k = 0;
  const id = () => `a${k++}`;
  await b.load(BASE + '/');
  acts.push({ id: id(), kind: 'enter', selector: 'input[name="q"]', pageUrl: b.url(), value: 'space', column: 'query' });
  acts.push({ id: id(), kind: 'click', selector: 'button.search-button', pageUrl: b.url(), value: 'Go', navigates: true });
  await b.load(BASE + '/search?q=space');
  const scrapeItems = () => {
    const lis = b.doc()!.querySelectorAll('li.book');
    for (const li of [lis[0], lis[1]]) {
      for (const sel of ['h3.title', 'span.price']) {
        const el = li.querySelector(sel)!;
        acts.push({ id: id(), kind: 'scrape_text', selector: pathSelector(el), pageUrl: b.url(), value: el.textContent!, field: sel.split('.')[1] });
      }
    }
  };
  scrapeItems();
  acts.push({ id: id(), kind: 'click', selector: 'a.next', pageUrl: b.url(), value: 'Next', navigates: true });
  await b.load(BASE + '/search?q=space&page=2');
  scrapeItems();
  return acts;
}

const input = { columns: ['query'], rows: [['space'], ['garden']] };

describe('tool_1 extract', () => {
  it('inserts a goto and builds scraped rows', async () => {
    const { trace, scrapedData } = extract(await demonstrate());
    expect(trace[0].kind).toBe('goto');
    expect(scrapedData.columns).toEqual(['title', 'price']);
    expect(scrapedData.rows).toHaveLength(4);
  });
});

describe('tool_2 generate + tool_3 translate', () => {
  it('generalizes element loop, pagination, and row loop', async () => {
    const { trace } = extract(await demonstrate());
    const script = synthesizeScript(trace);
    const text = scriptToText(script);
    expect(text).toContain('for each row in input_data:');
    expect(text).toContain('for each page (next "a.next"');
    expect(text).toContain('for each element in "body > main:nth-child(2) > ul.results > li.book":');
    expect(text).toContain('scrape text of "h3.title" as title');
    const expl = explanationToText(explainScript(script));
    expect(expl).toMatch(/For every book item on the page/);
    expect(expl).toMatch(/Type the current row’s “query” value/);
  });

  it('does not generalize a single example', () => {
    const t: TraceRow[] = [
      { id: '1', kind: 'goto', selector: '', value: BASE, column: '', field: '', pageUrl: BASE, navigates: true },
      { id: '2', kind: 'scrape_text', selector: 'body > ul.r:nth-child(1) > li:nth-child(1)', value: 'x', column: '', field: 'v', pageUrl: BASE, navigates: false },
    ];
    expect(synthesizeScript(t).map((s) => s.kind)).toEqual(['goto', 'scrape']);
  });
});

describe('tool_4 execute + tool_5 evaluate', () => {
  it('runs over all input rows and pages', async () => {
    const script = synthesizeScript(extract(await demonstrate()).trace);
    const b = fakeBrowser();
    const { data } = await runToCompletion(script, b, input, 'all_rows');
    expect(data.rows).toHaveLength(8); // 6 space + 2 garden
    expect(data.rows[0]).toEqual({ query: 'space', title: 'Orbit', price: '$0' });
    expect(data.rows[7].query).toBe('garden');
    const alerts = evaluateRun(script, b.doc(), data);
    expect(alerts[0].level).toBe('info');
  });

  it('first_row only', async () => {
    const script = synthesizeScript(extract(await demonstrate()).trace);
    const { data } = await runToCompletion(script, fakeBrowser(), input, 'first_row');
    expect(data.rows).toHaveLength(6);
  });

  it('alerts when the layout changed', async () => {
    const script = synthesizeScript(extract(await demonstrate()).trace);
    const b = fakeBrowser(2);
    const { data } = await runToCompletion(script, b, input, 'all_rows');
    const alerts = evaluateRun(script, b.doc(), data);
    expect(data.rows).toHaveLength(0);
    expect(alerts.some((a) => a.level === 'error' && /layout may have changed/.test(a.message))).toBe(true);
  });
});

describe('tool_1 match', () => {
  it('matches an explanation entity on the page', async () => {
    const script = synthesizeScript(extract(await demonstrate()).trace);
    const expl = explainScript(script);
    const ents = expl.flatMap((l) => l.parts.filter((p) => typeof p !== 'string')) as { text: string; selector: string }[];
    const title = ents.find((e) => e.selector.endsWith('h3.title'))!;
    const b = fakeBrowser();
    await b.load(BASE + '/search?q=space');
    expect(matchEntity(b.doc()!, title).count).toBe(4);
  });
});
