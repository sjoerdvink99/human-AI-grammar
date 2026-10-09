// screenshots*: capture views as self-contained SVG data URLs when a step is saved.
import type { ViewId } from "../../shared/types.ts";

export function captureView(view: ViewId): string | null {
  const svg = document.querySelector<SVGSVGElement>(`[data-view="${view}"] svg.chart`);
  if (!svg) return null;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const vb = svg.viewBox.baseVal;
  clone.setAttribute("width", String(vb?.width || svg.clientWidth));
  clone.setAttribute("height", String(vb?.height || svg.clientHeight));
  clone.setAttribute("style", "background:#fff;font-family:Helvetica,Arial,sans-serif");
  clone.querySelectorAll(".brush,.overlay").forEach((n) => n.remove());
  const xml = new XMLSerializer().serializeToString(clone);
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(xml)))}`;
}

/** Capture the views that carry the step's annotations (always including the scatterplot). */
export function captureViews(views: ViewId[]): string[] {
  const set = Array.from(new Set<ViewId>(["scatter", ...views.filter((v) => v !== "table")]));
  return set.map(captureView).filter((x): x is string => !!x);
}
