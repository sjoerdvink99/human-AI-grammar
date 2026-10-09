// Process 8: manual_assets → [human select] asset_category → [tool select] asset_previews
//            → [human select] manual_asset_choice → [tool execute] (in main.ts).
import { ASSETS, CATALOG_CATEGORIES } from '../shared/assets';
import type { AssetLabel } from '../shared/types';

export interface ManualPanelState {
  category: string; // asset_category_1
  thumbnails: Record<string, string>; // asset id → image URL
  labels: AssetLabel[];
}

/** [tool select] category → asset previews */
export function selectAssetPreviews(category: string) {
  return ASSETS.filter((a) => a.catalogCategory === category);
}

export function renderManualPanel(el: HTMLElement, st: ManualPanelState, onCategory: (c: string) => void, onChoose: (assetId: string) => void) {
  el.innerHTML = `<div class="cats">${CATALOG_CATEGORIES.map((c) => `<button class="cat ${c === st.category ? 'on' : ''}" data-c="${c}">${c}</button>`).join('')}</div><div class="gallery"></div>`;
  el.querySelectorAll<HTMLButtonElement>('.cat').forEach((b) => (b.onclick = () => onCategory(b.dataset.c!)));
  const gallery = el.querySelector('.gallery')!;
  for (const a of selectAssetPreviews(st.category)) {
    const label = st.labels.find((l) => l.assetId === a.id);
    const item = document.createElement('button');
    item.className = 'preview';
    item.title = label ? `${label.name}\n${label.description}\ntags: ${label.tags.join(', ')}` : 'not labelled yet';
    item.innerHTML = `${st.thumbnails[a.id] ? `<img src="${st.thumbnails[a.id]}" alt="">` : '<div class="noimg"></div>'}<span>${label?.name ?? a.id}</span>`;
    item.onclick = () => onChoose(a.id);
    gallery.appendChild(item);
  }
}
