// tool_2 extract: (r3 anchors)* + (r4 radius) -> (r6 zones)*
import type { Anchor, FloorPlan, Radius, Zone } from '../types';
import { circlePolygon, clipPolygon, polygonArea, roomAt } from '../geometry';

export function extractZones(anchors: Anchor[], radius: Radius, plan?: FloorPlan): Zone[] {
  if (!(radius > 0)) throw new Error('Radius (r4) must be positive');
  return anchors.map((a) => {
    const center: [number, number] = [a.x, a.y];
    let polygon = circlePolygon(center, radius);
    // Zones do not leak through walls: clip the circle to the room the anchor stands in.
    const room = plan ? roomAt(plan, center) : undefined;
    if (room) {
      const clipped = clipPolygon(polygon, room.polygon);
      if (clipped.length >= 3) polygon = clipped;
    }
    const round = (p: [number, number]): [number, number] => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
    polygon = polygon.map(round);
    return { id: `zone_${a.id}`, anchorId: a.id, center, radius, polygon, area: Math.round(polygonArea(polygon)) };
  });
}
