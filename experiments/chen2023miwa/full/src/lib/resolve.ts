// Turning (possibly loop-relative) selectors into absolute element paths on the current page.
import type { Selector } from './dsl.ts';
import type { Scope } from './translator.ts';
import { evaluateAll, evaluateOne, stepsToXPath } from './xpath.ts';

/** Absolute path for a selector given concrete loop-variable bindings (var -> absolute path). */
export function absPath(sel: Selector, bindings: ReadonlyMap<string, string>): string {
  if (!sel.root) return stepsToXPath(sel.steps);
  const base = bindings.get(sel.root);
  if (!base) throw new Error(`unbound variable ${sel.root}`);
  return sel.steps.length ? `${base}/${stepsToXPath(sel.steps, true).slice(2)}` : base;
}

/** Concrete instance paths of a collection path (whose last step has no index), from `start`. */
export function instances(doc: Document, collectionPath: string, start: number): string[] {
  const count = evaluateAll(doc, collectionPath).length;
  const out: string[] = [];
  for (let i = start; i <= count; i++) out.push(`${collectionPath}[${i}]`);
  return out;
}

/** Every absolute path a selector stands for when its enclosing loops run over the whole page. */
export function allPaths(doc: Document, sel: Selector, scopes: Scope[]): string[] {
  if (!sel.root) return [stepsToXPath(sel.steps)];
  const scope = scopes.find((s) => s.var === sel.root);
  if (!scope) return [];
  const outer = scopes.slice(0, scopes.indexOf(scope));
  const collPaths = allPaths(doc, scope.collection, outer);
  const out: string[] = [];
  for (const cp of collPaths) {
    for (const inst of instances(doc, cp, scope.start)) out.push(absPath(sel, new Map([[sel.root, inst]])));
  }
  return out;
}

/** tool_1 match: matched_elements for an entity — the elements on the current page. */
export function matchElements(doc: Document, sel: Selector, scopes: Scope[]): Element[] {
  const els: Element[] = [];
  for (const p of allPaths(doc, sel, scopes)) {
    for (const e of evaluateAll(doc, p)) if (!els.includes(e)) els.push(e);
  }
  return els;
}

export { evaluateOne };
