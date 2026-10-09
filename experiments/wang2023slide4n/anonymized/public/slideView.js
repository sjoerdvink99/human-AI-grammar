// Renders a slide (r19 deck slide or r23 custom slide) as a visual and supports direct editing:
// inline text edits, dragging, resizing and deleting elements ([human modify]) and text selection ([human select] → r20).

export const W = 960, H = 540;

export function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,link,meta').forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((n) => [...n.attributes].forEach((a) => { if (/^on/i.test(a.name) || /javascript:/i.test(a.value)) n.removeAttribute(a.name); }));
  return doc.body.innerHTML;
}

export function figureHtml(content) {
  if (content.mime === 'text/html') return `<div class="fig-table">${sanitizeHtml(content.data)}</div>`;
  const src = content.mime === 'image/svg+xml'
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(content.data)}`
    : `data:${content.mime};base64,${content.data}`;
  return `<img src="${src}" alt="notebook output">`;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function contentHtml(el) {
  switch (el.kind) {
    case 'bullets': return `<ul>${el.content.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>`;
    case 'code': return `<pre><code>${esc(el.content)}</code></pre>`;
    case 'figure': return figureHtml(el.content);
    default: return esc(el.content);
  }
}

function readContent(el, node) {
  if (el.kind === 'bullets') {
    const lis = [...node.querySelectorAll('li')].map((li) => li.innerText.trim()).filter(Boolean);
    return lis.length ? lis : node.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
  }
  return el.kind === 'code' ? node.innerText.replace(/\n$/, '') : node.innerText.trim();
}

/** Static (non-editable) HTML for thumbnails and export. */
export function slideStaticHtml(slide) {
  return `<div class="slide layout-${slide.layout}">${slide.elements.map((el) =>
    `<div class="el el-${el.kind}" style="left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px">${contentHtml(el)}</div>`).join('')}</div>`;
}

/**
 * @param {HTMLElement} host
 * @param {object} slide
 * @param {{onChange:(slide)=>void, onSelectText?:(sel)=>void, onFocusElement?:(id)=>void, focusedId?:string}} opts
 */
export function renderEditableSlide(host, slide, opts) {
  host.innerHTML = '';
  const frame = document.createElement('div');
  frame.className = 'slide-frame';
  const stage = document.createElement('div');
  stage.className = `slide editable layout-${slide.layout}`;
  frame.appendChild(stage);
  host.appendChild(frame);
  const scale = () => frame.clientWidth / W;
  const fit = () => { stage.style.transform = `scale(${scale()})`; frame.style.height = `${H * scale()}px`; };
  new ResizeObserver(fit).observe(frame);
  fit();

  const bodies = new Map();
  // Every commit first folds in pending inline text edits, so no edit is lost when another control re-renders the slide.
  const commit = (mutator) => {
    const next = structuredClone(slide);
    for (const [id, node] of bodies) {
      const t = next.elements.find((e) => e.id === id);
      const value = readContent(t, node);
      if (JSON.stringify(value) !== JSON.stringify(t.content)) Object.assign(t, { content: value, updated: false, stale: false });
    }
    mutator(next);
    if (JSON.stringify(next) === JSON.stringify(slide)) return false;
    opts.onChange(next);
    return true;
  };

  for (const el of slide.elements) {
    const box = document.createElement('div');
    box.className = `el el-${el.kind}${el.updated ? ' updated' : ''}${el.stale ? ' stale' : ''}${opts.focusedId === el.id ? ' focused' : ''}`;
    Object.assign(box.style, { left: `${el.x}px`, top: `${el.y}px`, width: `${el.w}px`, height: `${el.h}px` });
    box.dataset.id = el.id;
    const body = document.createElement('div');
    body.className = 'el-body';
    body.innerHTML = contentHtml(el);
    if (el.kind !== 'figure') {
      body.contentEditable = 'true';
      body.spellcheck = false;
      bodies.set(el.id, body);
      body.addEventListener('blur', () => { if (body.isConnected) commit(() => {}); });
    }
    body.addEventListener('focus', () => opts.onFocusElement?.(el.id));
    box.appendChild(body);

    if (el.updated || el.stale) {
      const badge = document.createElement('button');
      badge.className = 'badge';
      badge.textContent = el.updated ? 'updated from notebook ✓' : 'code changed — review ✓';
      badge.title = 'Acknowledge';
      badge.onclick = () => commit((s) => { const t = s.elements.find((e) => e.id === el.id); t.updated = false; t.stale = false; });
      box.appendChild(badge);
    }

    const handle = document.createElement('div');
    handle.className = 'handle move';
    handle.title = 'Drag to move';
    handle.textContent = '⠿';
    const resize = document.createElement('div');
    resize.className = 'handle resize';
    resize.title = 'Drag to resize';
    const del = document.createElement('button');
    del.className = 'handle delete';
    del.title = 'Delete element';
    del.textContent = '×';
    del.onpointerdown = (e) => { e.preventDefault(); commit((s) => { s.elements = s.elements.filter((e) => e.id !== el.id); }); };
    box.append(handle, resize, del);

    const drag = (mode) => (ev) => {
      ev.preventDefault();
      if (commit(() => {})) return; // pending text edit flushed and slide re-rendered; start the gesture again
      const sx = ev.clientX, sy = ev.clientY, k = scale();
      const start = { x: el.x, y: el.y, w: el.w, h: el.h };
      let cur = { ...start };
      const move = (e) => {
        const dx = (e.clientX - sx) / k, dy = (e.clientY - sy) / k;
        if (mode === 'move') cur = { ...start, x: Math.round(Math.min(W - 20, Math.max(-start.w + 20, start.x + dx))), y: Math.round(Math.min(H - 20, Math.max(0, start.y + dy))) };
        else cur = { ...start, w: Math.round(Math.max(40, start.w + dx)), h: Math.round(Math.max(24, start.h + dy)) };
        Object.assign(box.style, { left: `${cur.x}px`, top: `${cur.y}px`, width: `${cur.w}px`, height: `${cur.h}px` });
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (cur.x !== start.x || cur.y !== start.y || cur.w !== start.w || cur.h !== start.h) {
          commit((s) => Object.assign(s.elements.find((e) => e.id === el.id), cur));
        }
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    };
    handle.addEventListener('pointerdown', drag('move'));
    resize.addEventListener('pointerdown', drag('resize'));
    stage.appendChild(box);
  }

  // [human select] → r20 textSelection
  if (opts.onSelectText) {
    stage.addEventListener('mouseup', () => setTimeout(() => {
      const sel = window.getSelection();
      const text = sel?.toString() || '';
      const node = sel?.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement)?.closest('.el');
      opts.onSelectText(text.trim() && node ? { slideId: slide.id, elementId: node.dataset.id, text } : null);
    }));
  }
  return stage;
}
