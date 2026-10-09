// tool_1 — deterministic steps of the design. Pure functions, used by the browser and by the tests.

// ---------- P1 tool_1 extract: r1 photo → r2 cutout + r3_1 reference ----------

/**
 * Remove a roughly uniform background by flood-filling from the image border.
 * @param {Uint8ClampedArray} rgba  pixel data
 * @returns {{cutout: Uint8ClampedArray, reference: Uint8ClampedArray, bbox: {x:number,y:number,w:number,h:number}}}
 *   cutout and reference are cropped to bbox; reference is the cutout flattened on white.
 */
export function removeBackground(rgba, width, height, { tolerance = 48 } = {}) {
  const n = width * height;
  // background colour = median of border pixels per channel
  const border = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y++) border.push(y * width, y * width + width - 1);
  const median = (c) => {
    const v = border.map((i) => rgba[i * 4 + c]).sort((a, b) => a - b);
    return v[v.length >> 1];
  };
  const bg = [median(0), median(1), median(2)];
  const dist = (i) => {
    if (rgba[i * 4 + 3] < 16) return 0; // already transparent counts as background
    const dr = rgba[i * 4] - bg[0], dg = rgba[i * 4 + 1] - bg[1], db = rgba[i * 4 + 2] - bg[2];
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };
  const isBg = new Uint8Array(n);
  const stack = [];
  for (const i of border) if (!isBg[i] && dist(i) <= tolerance) { isBg[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop();
    const x = i % width, y = (i / width) | 0;
    const nb = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1];
    for (const j of nb) if (j >= 0 && !isBg[j] && dist(j) <= tolerance) { isBg[j] = 1; stack.push(j); }
  }
  // bounding box of the foreground
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let i = 0; i < n; i++) {
    if (isBg[i]) continue;
    const x = i % width, y = (i / width) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) { x0 = 0; y0 = 0; x1 = width - 1; y1 = height - 1; isBg.fill(0); } // nothing found: keep the whole photo
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const cutout = new Uint8ClampedArray(w * h * 4);
  const reference = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y + y0) * width + (x + x0);
      const di = (y * w + x) * 4;
      // soften the edge: foreground pixels touching background get partial alpha
      let alpha = isBg[si] ? 0 : rgba[si * 4 + 3];
      if (!isBg[si]) {
        const sx = x + x0, sy = y + y0;
        const touches = (sx > 0 && isBg[si - 1]) || (sx < width - 1 && isBg[si + 1]) || (sy > 0 && isBg[si - width]) || (sy < height - 1 && isBg[si + width]);
        if (touches) alpha = Math.round(alpha * 0.6);
      }
      for (let c = 0; c < 3; c++) {
        cutout[di + c] = rgba[si * 4 + c];
        reference[di + c] = Math.round((rgba[si * 4 + c] * alpha + 255 * (255 - alpha)) / 255);
      }
      cutout[di + 3] = alpha;
      reference[di + 3] = 255;
    }
  }
  return { cutout, reference, bbox: { x: x0, y: y0, w, h } };
}

// ---------- r6 settings / r7 layout ----------

export const ASPECTS = {
  '1:1': { width: 1024, height: 1024 },
  '4:5': { width: 960, height: 1200 },
  '16:9': { width: 1280, height: 720 },
  '9:16': { width: 720, height: 1280 },
};

export function canvasForAspect(aspect) {
  return { ...(ASPECTS[aspect] || ASPECTS['1:1']) };
}

/** Initial r7: products side by side on the lower part of the canvas. */
export function defaultLayout(canvas, sizes) {
  const count = sizes.length;
  const slot = canvas.width / Math.max(1, count);
  const maxH = canvas.height * 0.45;
  const boxes = sizes.map((s, i) => {
    const scale = Math.min((slot * 0.75) / s.width, maxH / s.height);
    const w = s.width * scale, h = s.height * scale;
    return { product: i, x: slot * i + (slot - w) / 2, y: canvas.height * 0.88 - h, w, h };
  });
  return { canvas: { ...canvas }, boxes };
}

/** Fit an existing layout into a new canvas (when the aspect setting changes). */
export function refitLayout(layout, canvas, sizes) {
  const sx = canvas.width / layout.canvas.width, sy = canvas.height / layout.canvas.height;
  const s = Math.min(sx, sy);
  return modifyLayout({
    canvas: { ...canvas },
    boxes: layout.boxes.map((b) => ({ ...b, x: b.x * sx + (b.w * (sx - s)) / 2, y: b.y * sy + b.h * (sy - s), w: b.w * s, h: b.h * s })),
  }, { sizes });
}

/**
 * P6 tool_1 modify: r7_2 (raw human edit) → r7_3. Snap to a grid, keep each box inside the canvas,
 * keep product aspect ratios, and enforce a minimum size.
 */
export function modifyLayout(layout, { grid = 8, minSize = 32, sizes } = {}) {
  const { width, height } = layout.canvas;
  const snap = (v) => Math.round(v / grid) * grid;
  const boxes = layout.boxes.map((b) => {
    let w = Math.max(minSize, b.w), h = Math.max(minSize, b.h);
    const size = sizes && sizes[b.product];
    if (size) {
      const ratio = size.width / size.height;
      h = w / ratio;
      if (h < minSize) { h = minSize; w = h * ratio; }
    }
    const fit = Math.min(1, width / w, height / h);
    w *= fit; h *= fit;
    const x = Math.min(Math.max(0, snap(b.x)), width - w);
    const y = Math.min(Math.max(0, snap(b.y)), height - h);
    return { product: b.product, x: round2(x), y: round2(y), w: round2(w), h: round2(h) };
  });
  return { canvas: { width, height }, boxes };
}

const round2 = (v) => Math.round(v * 100) / 100;

// ---------- P2 tool_1 translate: r3_2 proxies + r7 → r8 placement guides ----------

/** Re-root each proxy SVG as a nested <svg> occupying its layout box. Returns one fragment per box. */
export function translatePlacements(proxies, layout) {
  return layout.boxes
    .filter((b) => proxies[b.product])
    .map((b) => {
      const proxy = proxies[b.product];
      const viewBox = (proxy.match(/viewBox="([^"]+)"/) || [])[1] || '0 0 100 100';
      const inner = proxy.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
      return `<svg data-product="${b.product}" x="${r(b.x)}" y="${r(b.y)}" width="${r(b.w)}" height="${r(b.h)}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet">${inner}</svg>`;
    });
}

const r = (v) => Math.round(v);

// ---------- tool_1 compose: spec → prompt (r10, r16, r21) ----------

function specLines(spec) {
  return [
    `Scene: ${spec.scene}`,
    `Background: ${spec.background}`,
    `Lighting: ${spec.lighting}`,
    `Palette: ${spec.palette.join(', ')}`,
    spec.props.length ? `Props: ${spec.props.join('; ')}` : '',
    `Composition: ${spec.composition}`,
    spec.avoid.length ? `Avoid: ${spec.avoid.join('; ')}` : '',
  ].filter(Boolean);
}

/** P2: r4 + r5 + r9_1 → r10 */
export function composeGeneratePrompt(subject, style, spec) {
  return [`Create a product backdrop scene. Subject: ${subject.trim()}`, `Style: ${style.trim() || 'clean, modern product photography look'}`, ...specLines(spec)].join('\n');
}

/** P3: r4_2 + r5_2 + r9_2 → r16 */
export function composeEditPrompt(subject, style, spec) {
  return [`Edit the existing scene into a product backdrop. Subject: ${subject.trim()}`, `Style: ${style.trim() || 'keep the current style'}`, ...specLines(spec)].join('\n');
}

/** P4: r19 + r9_3 → r21 */
export function composeRefinePrompt(instruction, spec) {
  return [`Change the scene: ${instruction.trim()}`, 'Target scene after the change:', ...specLines(spec)].join('\n');
}

// ---------- tool_1 compose: layers + cutouts + layout → composite (r13, r18, r27) ----------

/**
 * Background layers, then the product cutouts at their layout boxes, then foreground layers.
 * @param {{layers: {name:string, depth:string, body:string, defs:string}[], cutouts: {dataUrl:string}[], layout: object}} input
 */
export function composeComposite({ layers, cutouts, layout }) {
  const { width, height } = layout.canvas;
  const defs = (layers.find((l) => l.defs) || {}).defs || '';
  const back = layers.filter((l) => l.depth !== 'foreground');
  const front = layers.filter((l) => l.depth === 'foreground');
  const products = layout.boxes
    .filter((b) => cutouts[b.product])
    .map((b) => `<image data-product="${b.product}" href="${cutouts[b.product].dataUrl}" x="${r(b.x)}" y="${r(b.y)}" width="${r(b.w)}" height="${r(b.h)}" preserveAspectRatio="xMidYMid meet"/>`);
  const group = (l) => `<g data-layer="${escapeAttr(l.name)}">${l.body}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${defs}${back.map(group).join('')}<g data-layer="products">${products.join('')}</g>${front.map(group).join('')}</svg>`;
}

function escapeAttr(s) {
  return String(s).replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c]);
}

// ---------- P2 tool_1 compose: → r14 design record ----------

export function composeRecord({ composite, scene, layers, cutouts, layout, prompt, spec, subject, style }) {
  return {
    id: `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    title: (subject || 'Untitled').slice(0, 60),
    style,
    prompt,
    spec,
    scene,
    layers,
    cutouts: cutouts.map((c) => ({ dataUrl: c.dataUrl, width: c.width, height: c.height })),
    layout,
    composite,
  };
}

// ---------- P7 tool_1 extract: r24 record → r25 scene + r26 layout ----------

export function extractRecord(record) {
  if (!record || !record.scene || !record.layout) throw new Error('record has no scene or layout');
  return { scene: record.scene, layout: structuredClone(record.layout) };
}

// ---------- P7 tool_1 compose: r25 scene + r26 layout → r27 layout guide ----------

/** The saved scene with its product boxes drawn as numbered outlines: a reusable template image. */
export function composeLayoutGuide(scene, layout) {
  const { width, height } = layout.canvas;
  const inner = scene.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const stroke = Math.max(2, Math.round(width / 300));
  const font = Math.max(14, Math.round(width / 28));
  const boxes = layout.boxes.map((b, i) => {
    const x = r(b.x), y = r(b.y), w = r(b.w), h = r(b.h);
    return `<g data-product="${b.product}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="rgba(255,255,255,0.18)" stroke="#ff3d7f" stroke-width="${stroke}" stroke-dasharray="${stroke * 4} ${stroke * 3}"/>` +
      `<rect x="${x}" y="${y}" width="${font * 1.6}" height="${font * 1.4}" fill="#ff3d7f"/>` +
      `<text x="${x + font * 0.8}" y="${y + font * 1.05}" font-family="sans-serif" font-size="${font}" font-weight="700" fill="#fff" text-anchor="middle">${i + 1}</text></g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${inner}<g data-layer="layout-guide">${boxes.join('')}</g></svg>`;
}
