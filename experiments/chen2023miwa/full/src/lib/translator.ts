// tool_3: grammar-based program translator. script -> explanation (numbered natural-language steps).
// Each statement kind has one template; element paths become hoverable entities (description_entity).
import type { Program, Selector, Stmt } from './dsl.ts';

/** Loop scope needed to resolve a variable-relative selector back to page elements. */
export interface Scope { var: string; collection: Selector; start: number }

export interface EntityRef {
  label: string;
  sel: Selector;
  scopes: Scope[];
  stmtId: string;
}

export type Segment = string | { entity: EntityRef };

export interface ExplanationLine {
  num: string;
  depth: number;
  stmtId: string;
  segments: Segment[];
}

const ORD = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const ordinal = (n: number) => ORD[n] ?? `${n}th`;

function entityLabel(sel: Selector): string {
  return sel.steps.at(-1)?.label ?? sel.root ?? 'element';
}

export function explain(p: Program): ExplanationLine[] {
  const lines: ExplanationLine[] = [];

  const ent = (sel: Selector, scopes: Scope[], stmtId: string, label = entityLabel(sel)): Segment => ({
    entity: { label, sel, scopes, stmtId },
  });
  /** "the title of this book" — the entity plus, for relative paths, the loop item it belongs to. */
  const target = (sel: Selector, scopes: Scope[], stmtId: string): Segment[] => {
    if (!sel.root) return ['the ', ent(sel, scopes, stmtId)];
    if (!sel.steps.length) return ['this ', ent(sel, scopes, stmtId, sel.root.replace(/_/g, ' '))];
    return ['the ', ent(sel, scopes, stmtId), ` of this ${sel.root.replace(/_/g, ' ')}`];
  };

  const emit = (stmts: Stmt[], prefix: string, depth: number, scopes: Scope[]) => {
    stmts.forEach((s, i) => {
      const num = `${prefix}${i + 1}`;
      const line = (segments: Segment[]) => lines.push({ num, depth, stmtId: s.id, segments });
      switch (s.kind) {
        case 'goto':
          line([`Go to the page ${s.url}.`]);
          break;
        case 'scrape':
          line(['Scrape the text of ', ...target(s.sel, scopes, s.id), ` and save it in column “${s.column}”.`]);
          break;
        case 'click':
          line(['Click ', ...target(s.sel, scopes, s.id), '.']);
          break;
        case 'enter': {
          const src = s.source;
          const what =
            src.type === 'literal'
              ? `Type “${src.text}” into `
              : src.row === null
                ? `Enter the “${src.column}” value of the current input row into `
                : `Enter the “${src.column}” value of input row ${src.row + 1} into `;
          line([what, ...target(s.sel, scopes, s.id), '.']);
          break;
        }
        case 'goBack':
          line(['Go back to the previous page.']);
          break;
        case 'foreach': {
          const coll = s.collection;
          const label = coll.steps.at(-1)?.label ?? 'item';
          const inner = coll.root ? [` inside this ${coll.root.replace(/_/g, ' ')}`] : [' on the page'];
          line([
            'For each ',
            ent(coll, scopes, s.id, label),
            ...inner,
            s.start > 1 ? `, starting with the ${ordinal(s.start)} one,` : '',
            ' do the following:',
          ]);
          emit(s.body, `${num}.`, depth + 1, [...scopes, { var: s.var, collection: s.collection, start: s.start }]);
          break;
        }
        case 'foreachRow':
          line([`For each row of the input data${s.start > 0 ? `, starting with row ${s.start + 1},` : ''} do the following:`]);
          emit(s.body, `${num}.`, depth + 1, scopes);
          break;
        case 'paginate':
          line(['On this page and on every following page reached by clicking ', ...target(s.next, scopes, s.id), ', do the following:']);
          emit(s.body, `${num}.`, depth + 1, scopes);
          lines.push({ num: `${num}.${s.body.length + 1}`, depth: depth + 1, stmtId: s.id, segments: ['Click ', ...target(s.next, scopes, s.id), ' if it exists; otherwise stop.'] });
          break;
      }
    });
  };
  emit(p.body, '', 0, []);
  return lines;
}

export function explanationText(lines: ExplanationLine[]): string {
  return lines
    .map((l) => `${'  '.repeat(l.depth)}${l.num}. ${l.segments.map((s) => (typeof s === 'string' ? s : s.entity.label)).join('')}`)
    .join('\n');
}
