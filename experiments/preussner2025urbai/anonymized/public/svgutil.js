// Small helpers for showing SVG artifacts in the browser.

/** Render an SVG string as a safe <img> (scripts never run in image context). */
export function svgImg(svg, alt = '') {
  const img = document.createElement('img');
  img.src = svgUrl(svg);
  img.alt = alt;
  img.draggable = false;
  return img;
}

export function svgUrl(svg) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function viewBoxOf(svg) {
  const m = String(svg).match(/viewBox\s*=\s*"([^"]+)"/);
  if (!m) return { x: 0, y: 0, width: 100, height: 100 };
  const [x, y, width, height] = m[1].trim().split(/[\s,]+/).map(Number);
  return { x, y, width, height };
}

/** Read a File into {svg} or {raster:{mime,base64,width,height}}. */
export async function readImageFile(file) {
  if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
    return { svg: await file.text(), name: file.name };
  }
  const dataUrl = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file);
  });
  const dims = await new Promise((res) => {
    const im = new Image();
    im.onload = () => res({ width: im.naturalWidth, height: im.naturalHeight });
    im.onerror = () => res({ width: 1024, height: 768 });
    im.src = dataUrl;
  });
  // keep prompts and storage manageable: downscale large rasters to max 1024px
  const max = 1024;
  let { width, height } = dims;
  let url = dataUrl;
  if (Math.max(width, height) > max) {
    const s = max / Math.max(width, height);
    width = Math.round(width * s); height = Math.round(height * s);
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    const im = new Image();
    await new Promise(r => { im.onload = r; im.src = dataUrl; });
    c.getContext('2d').drawImage(im, 0, 0, width, height);
    url = c.toDataURL('image/jpeg', 0.88);
  }
  const [, mime, base64] = url.match(/^data:([^;]+);base64,(.*)$/);
  return { raster: { mime, base64, width, height }, name: file.name };
}
