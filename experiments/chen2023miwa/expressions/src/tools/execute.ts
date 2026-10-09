// tool_4 execute: runs a script against the live page, one primitive per step.
// Used step-wise by the debugger (process 3) and to completion by runs (process 5).
import type { DataTable, InputData, RunRequest, Script, Stmt, StepResult } from '../types';
import { RowBuilder } from './extract';

/** The page the script acts on (the PageFrame in the app, jsdom in tests). */
export interface Browser {
  doc(): Document | null;
  url(): string;
  load(url: string): Promise<void>;
}

export interface ExecOptions {
  request?: RunRequest;
}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

function query(root: ParentNode, sel: string): Element[] {
  try {
    return Array.from(root.querySelectorAll(sel));
  } catch {
    return [];
  }
}

function scoped(scope: Element, rel: string): Element | null {
  if (!rel) return scope;
  try {
    return scope.querySelector(`:scope > ${rel}`) ?? scope.querySelector(rel);
  } catch {
    return null;
  }
}

/** URL a GET form would navigate to. */
export function formUrl(form: HTMLFormElement, baseUrl: string): string {
  const url = new URL(form.getAttribute('action') || baseUrl, baseUrl);
  url.search = '';
  for (const el of Array.from(form.elements) as HTMLInputElement[]) {
    if (!el.name || el.disabled) continue;
    const type = (el.type || '').toLowerCase();
    if (['submit', 'button', 'reset', 'file', 'image'].includes(type)) continue;
    if ((type === 'checkbox' || type === 'radio') && !el.checked) continue;
    url.searchParams.append(el.name, el.value);
  }
  return url.href;
}

/** URL a click on `el` navigates to, or null if it does not navigate. */
export function navigationTarget(el: Element, baseUrl: string): string | null {
  const a = el.closest('a[href]') as HTMLAnchorElement | null;
  if (a) {
    const href = a.getAttribute('href') ?? '';
    if (href.startsWith('#') || href.startsWith('javascript:')) return null;
    return new URL(href, baseUrl).href;
  }
  const btn = el.closest('button, input[type="submit"], input[type="image"]') as HTMLButtonElement | null;
  if (btn && btn.form && (btn.type === 'submit' || btn.tagName.toLowerCase() === 'input')) {
    return formUrl(btn.form, baseUrl);
  }
  return null;
}

class Abort extends Error {}

/**
 * Async generator over the script's execution. Each `next()` executes one
 * primitive statement (or enters one loop iteration) and yields its StepResult.
 * The generator's return value is the scraped data table.
 */
export async function* executeScript(
  script: Script,
  browser: Browser,
  input: InputData,
  opts: ExecOptions = {},
): AsyncGenerator<StepResult, DataTable, void> {
  const rows = new RowBuilder();
  const env: { row?: Record<string, string>; scope?: Element } = {};

  const doc = () => {
    const d = browser.doc();
    if (!d) throw new Abort('No page is loaded.');
    return d;
  };

  async function* block(stmts: Stmt[]): AsyncGenerator<StepResult, void, void> {
    for (const s of stmts) yield* stmt(s);
  }

  async function* stmt(s: Stmt): AsyncGenerator<StepResult, void, void> {
    const base = { stmtId: s.id, kind: s.kind } as const;
    switch (s.kind) {
      case 'goto': {
        await browser.load(s.url);
        yield { ...base, matched: 1, url: browser.url(), value: s.url };
        return;
      }
      case 'enter': {
        const el = query(doc(), s.selector)[0] as HTMLInputElement | undefined;
        const value = s.column ? env.row?.[s.column] ?? '' : s.literal ?? '';
        if (!el) {
          yield { ...base, selector: s.selector, matched: 0, url: browser.url(), error: 'Field not found on page.' };
          throw new Abort(`Field ${s.selector} not found.`);
        }
        el.value = value;
        el.dispatchEvent(new (el.ownerDocument.defaultView ?? window).Event('input', { bubbles: true }));
        yield { ...base, selector: s.selector, matched: 1, url: browser.url(), value, element: el };
        return;
      }
      case 'click':
      case 'submit': {
        const els = query(doc(), s.selector);
        const el = els[0];
        if (!el) {
          yield { ...base, selector: s.selector, matched: 0, url: browser.url(), error: 'Element not found on page.' };
          throw new Abort(`Element ${s.selector} not found.`);
        }
        let target: string | null;
        if (s.kind === 'submit') {
          const form = (el.tagName.toLowerCase() === 'form' ? el : el.closest('form')) as HTMLFormElement | null;
          target = form ? formUrl(form, browser.url()) : null;
        } else target = navigationTarget(el, browser.url());
        const before = browser.url();
        if (target) await browser.load(target);
        else (el as HTMLElement).click?.();
        yield {
          ...base, selector: s.selector, matched: els.length, url: browser.url(),
          value: target ? `navigated from ${before}` : 'clicked', element: target ? null : el,
        };
        return;
      }
      case 'scrape': {
        let el: Element | null;
        let matched: number;
        if (env.scope) {
          el = scoped(env.scope, s.selector);
          matched = el ? 1 : 0;
        } else {
          const els = query(doc(), s.selector);
          el = els[0] ?? null;
          matched = els.length;
        }
        let value = '';
        if (el) {
          if (s.attr === 'href') {
            const a = (el.closest('a[href]') ?? el.querySelector('a[href]')) as HTMLAnchorElement | null;
            value = a ? new URL(a.getAttribute('href')!, browser.url()).href : '';
          } else value = clean(el.textContent);
        }
        const emitted = rows.put(s.field, value);
        yield {
          ...base, selector: s.selector, matched, url: browser.url(), value, element: el, emitted,
          error: el ? undefined : 'No matching element; value left empty.',
        };
        return;
      }
      case 'forEachRow': {
        const all = input.rows.map((r) => Object.fromEntries(input.columns.map((c, i) => [c, r[i] ?? ''])));
        const list = opts.request === 'first_row' ? all.slice(0, 1) : all;
        for (let i = 0; i < list.length; i++) {
          env.row = list[i];
          rows.setPrefix(list[i]);
          yield { ...base, matched: list.length, url: browser.url(), value: `row ${i + 1} of ${list.length}` };
          yield* block(s.body);
          const emitted = rows.flush();
          if (emitted.length) yield { ...base, matched: list.length, url: browser.url(), value: `end of row ${i + 1}`, emitted };
        }
        env.row = undefined;
        rows.setPrefix({});
        return;
      }
      case 'forEachElement': {
        const items = query(doc(), s.collection);
        for (let i = 0; i < items.length; i++) {
          env.scope = items[i];
          yield { ...base, selector: s.collection, matched: items.length, url: browser.url(), value: `element ${i + 1} of ${items.length}`, element: items[i] };
          yield* block(s.body);
          const emitted = rows.flush();
          if (emitted.length) yield { ...base, selector: s.collection, matched: items.length, url: browser.url(), value: `end of element ${i + 1}`, emitted, element: items[i] };
        }
        env.scope = undefined;
        if (!items.length) yield { ...base, selector: s.collection, matched: 0, url: browser.url(), error: 'No elements matched the loop.' };
        return;
      }
      case 'paginate': {
        for (let page = 1; page <= s.maxPages; page++) {
          yield { ...base, selector: s.next, matched: 1, url: browser.url(), value: `page ${page}` };
          yield* block(s.body);
          const next = query(doc(), s.next)[0];
          const target = next ? navigationTarget(next, browser.url()) : null;
          if (!target || page === s.maxPages) break;
          await browser.load(target);
        }
        return;
      }
    }
  }

  try {
    yield* block(script);
  } catch (e) {
    if (!(e instanceof Abort)) throw e;
    yield { stmtId: '', kind: 'goto', matched: 0, url: browser.url(), error: `Run stopped: ${e.message}` };
  }
  const emitted = rows.flush();
  if (emitted.length) yield { stmtId: '', kind: 'goto', matched: 0, url: browser.url(), value: 'end of script', emitted };
  return rows.table();
}

/** Process 5: run to completion and return scraped_data_2. */
export async function runToCompletion(
  script: Script,
  browser: Browser,
  input: InputData,
  request: RunRequest,
  onStep?: (r: StepResult) => void,
): Promise<{ data: DataTable; errors: string[] }> {
  const gen = executeScript(script, browser, input, { request });
  const errors: string[] = [];
  for (;;) {
    const r = await gen.next();
    if (r.done) return { data: r.value, errors };
    if (r.value.error) errors.push(r.value.error);
    onStep?.(r.value);
  }
}
