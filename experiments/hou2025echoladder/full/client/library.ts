// Process 8 — Manually Add Scene Objects (desktop library panel).
// manual_assets -> [human select] asset_category -> [tool select] asset_previews -> [human select] manual_asset_choice -> [tool execute]
import { ASSETS } from '../shared/assets';
import { addFromLibrary } from './flows';
import { renderThumbnail } from './snapshot';
import { emit, store } from './store';

const UNLABELED = 'unlabeled';

/** manual_assets grouped by category (categories come from asset_labels). */
export function categories(): string[] {
  const cats = new Set(ASSETS.map((a) => store.labels.find((l) => l.assetId === a.id)?.category ?? UNLABELED));
  return [...cats].sort((a, b) => (a === UNLABELED ? 1 : b === UNLABELED ? -1 : a.localeCompare(b)));
}

/** [tool select] asset_category -> asset_previews */
export function previewsFor(category: string) {
  return ASSETS.filter((a) => (store.labels.find((l) => l.assetId === a.id)?.category ?? UNLABELED) === category).map((a) => ({
    assetId: a.id,
    name: store.labels.find((l) => l.assetId === a.id)?.name ?? a.id,
    thumbnail: renderThumbnail(a, 128),
  }));
}

export function renderLibrary(el: HTMLElement) {
  const cats = categories();
  if (!store.category || !cats.includes(store.category)) store.category = cats[0];
  el.innerHTML = `<div class="cats">${cats.map((c) => `<button data-cat="${c}" class="${c === store.category ? 'on' : ''}">${c}</button>`).join('')}</div>
    <div class="previews"></div>`;
  el.querySelectorAll<HTMLButtonElement>('[data-cat]').forEach((b) => {
    b.onclick = () => {
      store.category = b.dataset.cat!;
      emit();
    };
  });
  const grid = el.querySelector('.previews')!;
  for (const p of previewsFor(store.category)) {
    const item = document.createElement('button');
    item.className = 'preview';
    item.title = `Add ${p.name}`;
    item.innerHTML = `<img src="${p.thumbnail}" alt=""><span>${p.name}</span>`;
    item.onclick = () => addFromLibrary(p.assetId);
    grid.append(item);
  }
}
