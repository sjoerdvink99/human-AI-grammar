// Process 1 — Annotate 3D Asset Library (developer-facing, offline preparation).
// [tool translate] assets -> thumbnails (renderThumbnail) ; [model_1 extract]~ thumbnails -> asset_labels (server).
import { ASSET_BY_ID, ASSETS } from '../shared/assets';
import type { AssetLabel } from '../shared/types';
import { renderThumbnail } from './snapshot';
import { api } from './store';
import './style.css';

interface Row {
  assetId: string;
  hasThumbnail: boolean;
  label: AssetLabel | null;
  busy?: boolean;
  error?: string;
}
let rows: Row[] = [];
const tbody = document.querySelector('#assets tbody')!;
const progress = document.querySelector('#progress')!;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function render() {
  tbody.innerHTML = rows
    .map(
      (r) => `<tr>
      <td><code>${r.assetId}</code></td>
      <td>${r.hasThumbnail ? `<img src="/thumbnails/${r.assetId}.png?${Date.now() % 100000}" width="96" height="96">` : '<span class="muted">—</span>'}</td>
      <td>${r.label ? esc(r.label.name) : ''}</td>
      <td>${r.label ? esc(r.label.category) : ''}</td>
      <td class="small">${r.label ? r.label.labels.map(esc).join(', ') : ''}${r.error ? `<div class="err">⚠ ${esc(r.error)}</div>` : ''}</td>
      <td>${r.busy ? '<span class="spinner"></span>' : `<button data-id="${r.assetId}" ${r.hasThumbnail ? '' : 'disabled'}>Annotate</button>`}</td>
    </tr>`,
    )
    .join('');
  tbody.querySelectorAll<HTMLButtonElement>('button[data-id]').forEach((b) => (b.onclick = () => annotate([rows.find((r) => r.assetId === b.dataset.id)!])));
}

async function load() {
  rows = await api<Row[]>('/api/assets');
  render();
}

async function renderThumbnails() {
  let n = 0;
  for (const a of ASSETS) {
    await api(`/api/thumbnails/${a.id}`, { png: renderThumbnail(ASSET_BY_ID.get(a.id)!, 384) });
    progress.textContent = `rendered ${++n}/${ASSETS.length}`;
  }
  await load();
}

async function annotate(targets: Row[], concurrency = 4) {
  const queue = [...targets];
  let done = 0;
  const worker = async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      r.busy = true;
      r.error = undefined;
      render();
      try {
        r.label = await api<AssetLabel>(`/api/annotate/${r.assetId}`, {});
      } catch (e) {
        r.error = (e as Error).message;
      }
      r.busy = false;
      progress.textContent = `annotated ${++done}/${targets.length}`;
      render();
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
}

document.querySelector<HTMLButtonElement>('#render')!.onclick = renderThumbnails;
document.querySelector<HTMLButtonElement>('#annotate')!.onclick = async () => {
  if (rows.some((r) => !r.hasThumbnail)) await renderThumbnails();
  annotate(rows.filter((r) => !r.label));
};
document.querySelector<HTMLButtonElement>('#annotate-all')!.onclick = async () => {
  if (rows.some((r) => !r.hasThumbnail)) await renderThumbnails();
  annotate(rows);
};
load();
