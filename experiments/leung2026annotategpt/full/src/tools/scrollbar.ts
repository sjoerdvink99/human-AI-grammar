// Process 6, [tool translate]: annotation_clusters* + located_annotations* + highlights* -> scrollbar
import type { AnnotationCluster, Highlight, LocatedAnnotation, ScrollMarker } from '../types';

export function buildScrollMarkers(
  clusters: AnnotationCluster[],
  annotations: LocatedAnnotation[],
  highlights: Highlight[],
  pageCount: number,
): ScrollMarker[] {
  const pos = (page: number, y: number) => (page + y) / Math.max(1, pageCount);
  const markers: ScrollMarker[] = clusters.map((c) => ({
    id: c.id,
    kind: 'manual',
    page: c.page,
    y: c.bbox.y,
    position: pos(c.page, c.bbox.y),
    label: c.purpose ? `Your annotation: ${c.purpose}` : 'Your annotation',
  }));
  for (const h of highlights) {
    const a = annotations.find((x) => x.id === h.annotationId);
    const r = h.rects[0];
    if (!a || !r) continue;
    markers.push({
      id: a.id,
      kind: h.color === 'pending' ? 'assistant' : h.color,
      page: r.page,
      y: r.y,
      position: pos(r.page, r.y),
      label: `${h.color === 'pending' ? 'Assistant suggestion' : h.color === 'accept' ? 'Accepted' : 'Helpful'}: ${a.feedback}`,
    });
  }
  return markers.sort((a, b) => a.position - b.position);
}
