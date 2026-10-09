// tool_3 translate: script -> explanation (step-by-step prose with entities)
import type { Entity, Explanation, ExplLine, Script, Stmt } from '../types';
import { absoluteSelector, describeSelector } from './selectors';

const ent = (selector: string, text = describeSelector(selector)): Entity => ({ text, selector });

function explainBlock(stmts: Script, depth: number, ctx: { collection?: string }, out: ExplLine[]) {
  for (const s of stmts) {
    out.push({ stmtId: s.id, depth, parts: explainStmt(s, ctx) });
    if (s.kind === 'forEachElement') explainBlock(s.body, depth + 1, { collection: s.collection }, out);
    else if ('body' in s) explainBlock(s.body, depth + 1, ctx, out);
  }
}

function explainStmt(s: Stmt, ctx: { collection?: string }): (string | Entity)[] {
  switch (s.kind) {
    case 'goto':
      return [`Open the page ${s.url}.`];
    case 'enter':
      return s.column
        ? ['Type the current row’s “', s.column, '” value into the ', ent(s.selector), '.']
        : [`Type “${s.literal ?? ''}” into the `, ent(s.selector), '.'];
    case 'click':
      return ['Click the ', ent(s.selector), s.navigates ? ' and wait for the next page.' : '.'];
    case 'submit':
      return ['Submit the ', ent(s.selector), ' and wait for the results page.'];
    case 'scrape': {
      const inLoop = !!ctx.collection;
      const abs = inLoop ? absoluteSelector(ctx.collection!, s.selector) : s.selector;
      const what = s.attr === 'href' ? 'link address' : 'text';
      const target = s.selector ? ent(abs, describeSelector(abs)) : ent(abs, 'element itself');
      const ex = s.example ? ` (e.g. “${s.example.length > 50 ? s.example.slice(0, 50) + '…' : s.example}”)` : '';
      return [`Extract the ${what} of ${inLoop ? 'its' : 'the'} `, target, ` into column “${s.field}”${ex}.`];
    }
    case 'forEachRow':
      return ['For each row of the input data, do the following:'];
    case 'forEachElement':
      return [
        'For every ',
        ent(s.collection, describeSelector(s.collection)),
        ' on the page (generalized from the examples you demonstrated):',
      ];
    case 'paginate':
      return [
        'On this page and each following page — reached by clicking the ',
        ent(s.next),
        `, up to ${s.maxPages} pages in total:`,
      ];
  }
}


export function explainScript(script: Script): Explanation {
  const out: ExplLine[] = [];
  explainBlock(script, 0, {}, out);
  return out;
}

export function explanationToText(e: Explanation): string {
  return e.map((l) => '  '.repeat(l.depth) + l.parts.map((p) => (typeof p === 'string' ? p : p.text)).join('')).join('\n');
}
