import { initWrite } from './write.js';
import { initRead, onShowRead } from './annotated.js';

export async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function showTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.getElementById('tab-write').classList.toggle('hidden', name !== 'write');
  document.getElementById('tab-read').classList.toggle('hidden', name !== 'read');
  if (name === 'read') onShowRead();
}

document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));
document.getElementById('reset').addEventListener('click', async () => {
  if (!confirm('Discard this document, its AI history and all reader views?')) return;
  await api('POST', '/api/reset');
  location.reload();
});

const doc = await api('GET', '/api/doc');
initWrite(doc);
await initRead();
