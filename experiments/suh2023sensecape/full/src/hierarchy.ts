/** Pure helpers over the hierarchy (artifact graph of canvases). */
import type { Canvas } from './types';

export type Canvases = Record<string, Canvas>;

const byCreated = (a: Canvas, b: Canvas) => a.createdAt - b.createdAt;

export function roots(c: Canvases): Canvas[] {
  return Object.values(c).filter((x) => !x.parentId || !c[x.parentId]).sort(byCreated);
}

export function children(c: Canvases, id: string): Canvas[] {
  return Object.values(c).filter((x) => x.parentId === id).sort(byCreated);
}

export function descendants(c: Canvases, id: string): string[] {
  const out: string[] = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    out.push(cur);
    for (const ch of children(c, cur)) stack.push(ch.id);
  }
  return out;
}

export function rootOf(c: Canvases, id: string): string {
  let cur = c[id];
  const seen = new Set<string>();
  while (cur?.parentId && c[cur.parentId] && !seen.has(cur.id)) {
    seen.add(cur.id);
    cur = c[cur.parentId];
  }
  return cur.id;
}

export function pathTo(c: Canvases, id: string): Canvas[] {
  const out: Canvas[] = [];
  let cur: Canvas | undefined = c[id];
  while (cur) {
    out.unshift(cur);
    cur = cur.parentId ? c[cur.parentId] : undefined;
  }
  return out;
}
