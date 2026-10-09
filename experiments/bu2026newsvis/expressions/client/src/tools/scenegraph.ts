import type { View } from 'vega';
import type { SceneNode, Rect } from '../../../shared/types.ts';

export interface SceneIndex {
  root: SceneNode;
  /** mark items (role "mark") by id, with their SVG element and absolute bounds */
  items: Map<string, { el: SVGElement | null; datum: Record<string, unknown>; bounds: Rect; markType: string }>;
  size: { w: number; h: number };
}

const DATA_ROLES = new Set(['mark']);

/** tool_3 translate: vega_spec (rendered view) -> scenegraph (graph of marks and items) */
export function extractScenegraph(view: View, svg: SVGSVGElement | null): SceneIndex {
  const items: SceneIndex['items'] = new Map();
  const [ox, oy] = (view as any).origin?.() ?? [0, 0];
  const w = Number(svg?.getAttribute('width')) || view.width();
  const h = Number(svg?.getAttribute('height')) || view.height();

  function walkMark(mark: any, path: string, dx: number, dy: number): SceneNode {
    const node: SceneNode = { id: path, role: mark.role ?? 'mark', markType: mark.marktype, children: [] };
    (mark.items ?? []).forEach((item: any, i: number) => {
      const id = `${path}.${i}`;
      const b = item.bounds;
      const bounds: Rect | undefined = b && Number.isFinite(b.x1) ? { x: b.x1 + dx, y: b.y1 + dy, w: b.x2 - b.x1, h: b.y2 - b.y1 } : undefined;
      const child: SceneNode = { id, role: 'item', markType: mark.marktype, bounds, children: [] };
      if (item.datum && typeof item.datum === 'object' && DATA_ROLES.has(mark.role)) {
        child.datum = Object.fromEntries(Object.entries(item.datum).filter(([k]) => !k.startsWith('Symbol') && typeof k === 'string').slice(0, 12));
        if (bounds) items.set(id, { el: item._svg ?? null, datum: item.datum, bounds, markType: mark.marktype });
      }
      if (mark.marktype === 'group' && Array.isArray(item.items)) {
        const gx = dx + (item.x ?? 0), gy = dy + (item.y ?? 0);
        item.items.forEach((m: any, j: number) => child.children.push(walkMark(m, `${id}/m${j}`, gx, gy)));
      }
      node.children.push(child);
    });
    return node;
  }

  const root = walkMark((view.scenegraph() as any).root, 'root', ox, oy);
  return { root, items, size: { w, h } };
}

/** Counts nodes for display. */
export function countNodes(n: SceneNode): number { return 1 + n.children.reduce((a, c) => a + countNodes(c), 0); }
