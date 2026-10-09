// CSS selector helpers shared by recording, synthesis, and explanation.

export interface Segment {
  raw: string;
  id?: string;
  tag?: string;
  classes: string[];
  nth?: number;
}

const CLASS_OK = /^[A-Za-z_-][\w-]*$/;

function classesOf(el: Element): string[] {
  return Array.from(el.classList).filter((c) => !c.startsWith('__hx') && CLASS_OK.test(c)).slice(0, 2);
}

function nthChild(el: Element): number {
  let i = 1;
  let s = el.previousElementSibling;
  while (s) {
    i++;
    s = s.previousElementSibling;
  }
  return i;
}

function idOk(id: string) {
  return /^[A-Za-z][\w-]*$/.test(id) && !/\d{3,}/.test(id);
}

/**
 * Positional path selector, used for scraped elements so that synthesis can
 * generalize over sibling indices: `ul.results > li.book:nth-child(2) > h3.title`.
 */
export function pathSelector(el: Element): string {
  const segs: string[] = [];
  let cur: Element | null = el;
  while (cur && cur.tagName.toLowerCase() !== 'html') {
    const tag = cur.tagName.toLowerCase();
    if (tag === 'body') break;
    if (cur.id && idOk(cur.id)) {
      segs.unshift(`#${cur.id}`);
      break;
    }
    const cls = classesOf(cur).map((c) => '.' + c).join('');
    segs.unshift(`${tag}${cls}:nth-child(${nthChild(cur)})`);
    cur = cur.parentElement;
  }
  if (segs.length && !segs[0].startsWith('#')) segs.unshift('body');
  return segs.join(' > ');
}

function unique(doc: Document, sel: string, el: Element) {
  try {
    const all = doc.querySelectorAll(sel);
    return all.length === 1 && all[0] === el;
  } catch {
    return false;
  }
}

/** Short, stable selector for click / enter targets (links, buttons, fields). */
export function targetSelector(el: Element): string {
  const doc = el.ownerDocument;
  const tag = el.tagName.toLowerCase();
  if (el.id && idOk(el.id) && unique(doc, `#${el.id}`, el)) return `#${el.id}`;
  const name = el.getAttribute('name');
  if (name && /^[\w-]+$/.test(name) && unique(doc, `${tag}[name="${name}"]`, el)) return `${tag}[name="${name}"]`;
  const cls = classesOf(el);
  if (cls.length) {
    const s = `${tag}.${cls.join('.')}`;
    if (unique(doc, s, el)) return s;
  }
  return pathSelector(el);
}

const SEG_RE = /^([a-z][a-z0-9]*)((?:\.[A-Za-z_-][\w-]*)*)(?::nth-child\((\d+)\))?$/;

export function parseSegment(raw: string): Segment | null {
  const r = raw.trim();
  if (/^#[A-Za-z][\w-]*$/.test(r)) return { raw: r, id: r.slice(1), classes: [] };
  const m = SEG_RE.exec(r);
  if (!m) return null;
  return {
    raw: r,
    tag: m[1],
    classes: m[2] ? m[2].split('.').filter(Boolean) : [],
    nth: m[3] ? Number(m[3]) : undefined,
  };
}

/** Parse a `a > b > c` path into segments; null if it uses other CSS syntax. */
export function parsePath(sel: string): Segment[] | null {
  const parts = sel.split('>').map((s) => s.trim());
  const segs: Segment[] = [];
  for (const p of parts) {
    const s = parseSegment(p);
    if (!s) return null;
    segs.push(s);
  }
  return segs;
}

export function segmentBase(s: Segment): string {
  if (s.id) return `#${s.id}`;
  return `${s.tag}${s.classes.map((c) => '.' + c).join('')}`;
}

export function joinPath(segs: Segment[]): string {
  return segs.map((s) => s.raw).join(' > ');
}

/** Combine a loop collection selector with a relative child selector. */
export function absoluteSelector(collection: string, relative: string): string {
  if (!relative) return collection;
  return `${collection} > ${relative}`;
}

const TAG_NOUN: Record<string, string> = {
  a: 'link', button: 'button', input: 'field', textarea: 'text box', select: 'menu',
  li: 'item', tr: 'row', td: 'cell', th: 'header cell', img: 'image', form: 'form',
  h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading',
  p: 'paragraph', span: 'text', div: 'block', em: 'text', strong: 'text', ul: 'list', ol: 'list',
  table: 'table', article: 'article', section: 'section', nav: 'navigation bar',
};

function humanize(s: string) {
  return s.replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().trim();
}

/** A readable noun phrase for the element(s) a selector refers to. */
export function describeSelector(sel: string): string {
  const last = sel.split(/\s*>\s*|\s+/).filter(Boolean).pop() ?? sel;
  const named = /^([a-z0-9]+)\[name="([^"]+)"\]$/.exec(last);
  if (named) return `“${named[2]}” ${TAG_NOUN[named[1]] ?? 'element'}`;
  const seg = parseSegment(last);
  if (!seg) return `element ${sel}`;
  if (seg.id) return `#${seg.id} element`;
  const noun = TAG_NOUN[seg.tag!] ?? 'element';
  if (seg.classes.length) {
    const c = humanize(seg.classes[0]);
    return c.endsWith(noun) ? c : `${c} ${noun}`;
  }
  return seg.nth ? `${noun} #${seg.nth}` : noun;
}

/** Field (column) name suggested for a scraped element. */
export function fieldNameFor(el: Element): string {
  const cls = classesOf(el)[0];
  if (cls) return cls.replace(/-/g, '_');
  return el.tagName.toLowerCase();
}
