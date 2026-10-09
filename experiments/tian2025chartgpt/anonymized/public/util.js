export async function api(path, body, method) {
  const res = await fetch(path, {
    method: method || (body === undefined ? 'GET' : 'POST'),
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || data?.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/** el('div.cls', {attrs}, ...children) */
export function el(tag, attrs = {}, ...children) {
  const [name, ...classes] = tag.split('.');
  const node = document.createElement(name || 'div');
  if (classes.length) node.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'value') node.value = v;
    else if (k === 'checked' || k === 'selected' || k === 'disabled') node[k] = !!v;
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) node.append(c instanceof Node ? c : String(c));
  return node;
}

export const $ = (s) => document.querySelector(s);

export function highlightJson(obj) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return esc(JSON.stringify(obj, null, 2)).replace(
    /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/g,
    (m, str, colon, bool, num) => str ? `<span class="${colon ? 'k' : 's'}">${str}</span>${colon || ''}` : bool ? `<span class="b">${bool}</span>` : `<span class="n">${num}</span>`,
  );
}

export function summarizeSteps(steps) {
  const out = [];
  if (steps.mark) out.push(steps.mark);
  if (steps.encoding) out.push(...Object.entries(steps.encoding).filter(([, f]) => f).map(([c, f]) => `${c}: ${f === '__count' ? 'count' : f}`));
  if (steps.aggregate && steps.aggregate.op !== 'none') out.push(`${steps.aggregate.op}${steps.aggregate.field ? `(${steps.aggregate.field})` : ''}`);
  for (const f of steps.filters || []) out.push(`${f.field} ${f.op} ${Array.isArray(f.value) ? f.value.join('|') : f.value}`);
  if (steps.sort && steps.sort.channel !== 'none') out.push(`sort ${steps.sort.channel} ${steps.sort.order === 'descending' ? '↓' : '↑'}`);
  return out;
}
