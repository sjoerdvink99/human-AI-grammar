// Element paths: building them from DOM elements (tool_1), printing and evaluating them.
import type { Step } from './types.ts';

const TAG_NAMES: Record<string, string> = {
  a: 'link', button: 'button', input: 'text field', textarea: 'text box', select: 'menu', img: 'image',
  h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', p: 'paragraph', li: 'list item',
  tr: 'row', td: 'cell', th: 'header cell', table: 'table', ul: 'list', ol: 'list', span: 'text',
  div: 'block', dd: 'value', dt: 'term', form: 'form', section: 'section', main: 'main area',
  body: 'page', html: 'document', header: 'header', nav: 'navigation', tbody: 'table body', label: 'label',
};

/** A short human label for an element: its first class name, else name/placeholder/aria-label, else a tag noun. */
export function labelOf(el: Element): string {
  const cls = (el.getAttribute('class') ?? '').trim().split(/\s+/)[0];
  if (cls) {
    const name = cls.replace(/[-_]+/g, ' ');
    // "next" on a link reads better as "next link"; "search button" stays as is
    const noun = el.tagName === 'A' ? 'link' : el.tagName === 'BUTTON' ? 'button' : '';
    return noun && !name.endsWith(noun) ? `${name} ${noun}` : name;
  }
  const named = el.getAttribute('aria-label') ?? el.getAttribute('name') ?? el.getAttribute('placeholder');
  if (named) return named.replace(/[-_]+/g, ' ');
  // an unlabelled only child (e.g. the <a> inside <h3 class="title">) takes its parent's label
  const parent = el.parentElement;
  if (parent && parent.children.length === 1 && parent.getAttribute('class')) return labelOf(parent);
  const tag = el.tagName.toLowerCase();
  return TAG_NAMES[tag] ?? tag;
}

/** Absolute path from <html> to el, one positional step per ancestor. */
export function stepsOf(el: Element): Step[] {
  const steps: Step[] = [];
  let cur: Element | null = el;
  while (cur) {
    const tag = cur.tagName.toLowerCase();
    let index = 1;
    let sib = cur.previousElementSibling;
    while (sib) {
      if (sib.tagName.toLowerCase() === tag) index++;
      sib = sib.previousElementSibling;
    }
    steps.unshift({ tag, index, label: labelOf(cur) });
    cur = cur.parentElement;
  }
  return steps;
}

export function stepsToXPath(steps: Step[], relative = false): string {
  const body = steps.map((s) => (s.index === null ? s.tag : `${s.tag}[${s.index}]`)).join('/');
  return relative ? (body ? `./${body}` : '.') : `/${body}`;
}

export function sameSteps(a: Step[], b: Step[]): boolean {
  return a.length === b.length && a.every((s, i) => s.tag === b[i]!.tag && s.index === b[i]!.index);
}

export function evaluateAll(doc: Document, xpath: string, context?: Node): Element[] {
  const out: Element[] = [];
  try {
    const res = doc.evaluate(xpath, context ?? doc, null, 7 /* ORDERED_NODE_SNAPSHOT_TYPE */, null);
    for (let i = 0; i < res.snapshotLength; i++) {
      const n = res.snapshotItem(i);
      if (n && n.nodeType === 1) out.push(n as Element);
    }
  } catch {
    /* invalid path: no match */
  }
  return out;
}

export function evaluateOne(doc: Document, xpath: string): Element | null {
  return evaluateAll(doc, xpath)[0] ?? null;
}

export function textOf(el: Element): string {
  const anyEl = el as HTMLElement;
  if ('value' in anyEl && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) {
    return String((anyEl as HTMLInputElement).value ?? '');
  }
  return (anyEl.innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
}
