import type { SvgImage } from '../../shared/types';

/**
 * [tool_2 modify] : r7_1 chosen image -> r7_2 image with its background removed and cropped to the object.
 * Deterministic: removes the <g id="background"> group (plus full-canvas backdrop rects when the model
 * did not use the group), then sets the viewBox to the object's bounding box with a small margin.
 */
export function tool2Modify(image: SvgImage): SvgImage {
  const doc = new DOMParser().parseFromString(image.svg, 'image/svg+xml');
  const svg = doc.documentElement;
  if (svg.nodeName !== 'svg') return image;

  const bg = doc.getElementById('background');
  if (bg) bg.remove();
  else {
    // Fallback: drop top-level rects that cover (nearly) the whole canvas.
    const vb = (svg.getAttribute('viewBox') ?? '0 0 512 512').split(/[\s,]+/).map(Number);
    for (const r of Array.from(svg.children)) {
      if (r.nodeName !== 'rect') continue;
      const w = parseFloat(r.getAttribute('width') ?? '0');
      const h = parseFloat(r.getAttribute('height') ?? '0');
      if (w >= vb[2] * 0.9 && h >= vb[3] * 0.9) r.remove();
    }
  }

  // Measure the remaining content in a hidden host to crop the viewBox.
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-10000px;top:0;width:512px;height:512px;visibility:hidden';
  const live = document.importNode(svg, true) as unknown as SVGSVGElement;
  host.appendChild(live);
  document.body.appendChild(host);
  try {
    const target = (live.querySelector('#object') as SVGGraphicsElement | null) ?? live;
    const b = target.getBBox();
    if (b.width > 0 && b.height > 0) {
      const m = Math.max(b.width, b.height) * 0.06;
      svg.setAttribute('viewBox', `${b.x - m} ${b.y - m} ${b.width + 2 * m} ${b.height + 2 * m}`);
    }
  } catch {
    /* keep original viewBox */
  } finally {
    host.remove();
  }
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  return { id: `${image.id}-nobg`, title: image.title, svg: new XMLSerializer().serializeToString(svg) };
}

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
