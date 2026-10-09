export async function api(path, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

export const $ = (sel) => document.querySelector(sel);
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3500);
}

/** Show a loading line in `el` while `fn` runs; show errors inline. */
export async function withLoading(el, label, fn) {
  const box = document.createElement('div');
  box.className = 'loading'; box.textContent = label;
  el.appendChild(box);
  try { return await fn(); }
  catch (e) { const err = document.createElement('div'); err.className = 'error'; err.textContent = `Failed: ${e.message}. Try again.`; el.appendChild(err); throw e; }
  finally { box.remove(); }
}
