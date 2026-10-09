// tool_2 select — deterministic selections from the collection r1
import type { Annotation, CollectionImage } from "../types.ts";

/** Process 1, tool_2 select (r1* + r4 -> r5): the image to study next. */
export function selectStudyImage(
  images: CollectionImage[],
  annotations: Annotation[],
  studied: string[],
  preferred?: string | null,
): CollectionImage | undefined {
  if (preferred) {
    const hit = images.find((i) => i.id === preferred);
    if (hit) return hit;
  }
  const annotated = new Set(annotations.map((a) => a.imageId));
  return (
    images.find((i) => !annotated.has(i.id) && !studied.includes(i.id)) ??
    images.find((i) => !annotated.has(i.id)) ??
    images[0]
  );
}

/** Process 3, tool_2 select (r22 + r1* -> r24): validate the model's recommendation against r1. */
export function selectNextImage(
  images: CollectionImage[],
  recommendedId: string | undefined,
  currentId: string,
  studied: string[],
  annotations: Annotation[],
): CollectionImage | undefined {
  const rec = images.find((i) => i.id === recommendedId && i.id !== currentId);
  if (rec) return rec;
  return selectStudyImage(
    images.filter((i) => i.id !== currentId),
    annotations,
    [...studied, currentId],
  );
}
