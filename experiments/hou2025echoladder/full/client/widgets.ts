// [tool translate] suggestions -> suggestion_widgets (desktop panels). The VR equivalent is in vr.ts.
import type { Action } from '../shared/types';
import { assetName, regenerate, retryActions, toggleSuggestion } from './flows';
import { latestActions, store, type Round, type WidgetItem } from './store';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function describeAction(a: Action): string {
  const f = (v?: number[]) => (v ? `[${v.map((n) => +n.toFixed(2)).join(', ')}]` : '');
  if (a.type === 'add')
    return `➕ add <b>${esc(a.name)}</b> at ${f(a.position)}${
      a.assetId ? ` → <span class="match" title="${esc(a.assetQuery?.description ?? '')}">${esc(assetName(a.assetId))} (${a.matchScore?.toFixed(2)})</span>` : ''
    }`;
  if (a.type === 'delete') return `✖ delete <code>${esc(a.objectId)}</code>`;
  const parts = [
    a.position && `pos ${f(a.position)}`,
    a.rotation && `rot ${f(a.rotation)}`,
    a.scale && `scale ${f(a.scale)}`,
    a.color && `colour <span class="swatch" style="background:${a.color}"></span>${a.color}`,
    a.material && `material ${a.material}`,
  ].filter(Boolean);
  return `✎ <code>${esc(a.objectId)}</code> ${parts.join(', ')}`;
}

function card(round: Round, item: WidgetItem, idx: number): HTMLElement {
  const el = document.createElement('div');
  el.className = `widget ${item.applied ? 'applied' : ''} ${item.status}`;
  const actions = latestActions(item);
  const busy = item.status === 'translating' || item.status === 'regenerating';
  const statusText =
    item.status === 'translating'
      ? '<span class="spinner"></span> preparing actions…'
      : item.status === 'regenerating'
        ? '<span class="spinner"></span> regenerating actions…'
        : item.status === 'error'
          ? `<span class="err">⚠ ${esc(item.error ?? 'failed')}</span>`
          : `${actions?.length ?? 0} action(s)${item.actionVersions.length > 1 ? ` · version ${item.actionVersions.length}` : ''}`;
  el.innerHTML = `
    <div class="w-head"><span class="w-num">${idx + 1}</span><span class="w-title">${esc(item.suggestion.title)}</span>
      ${item.applied ? '<span class="badge">applied</span>' : ''}</div>
    <p class="w-desc">${esc(item.suggestion.description)}</p>
    <div class="w-status">${statusText}${item.error && item.status === 'ready' ? ` <span class="err">⚠ ${esc(item.error)}</span>` : ''}</div>
    ${
      actions
        ? `<details class="w-actions"><summary>Actions</summary><ul>${actions.map((a) => `<li>${describeAction(a)}</li>`).join('')}</ul>
           ${item.warnings.length ? `<div class="muted small">${item.warnings.map(esc).join('<br>')}</div>` : ''}</details>`
        : ''
    }
    <div class="w-buttons">
      ${
        item.status === 'error' && !actions
          ? `<button data-act="retry">Retry</button>`
          : `<button class="primary" data-act="toggle" ${busy || !actions ? 'disabled' : ''}>${item.applied ? 'Undo' : 'Apply'}</button>
             <button data-act="regen" ${busy || !actions ? 'disabled' : ''} title="Generate a new set of actions for this suggestion from the current scene">↻ Regenerate</button>`
      }
    </div>`;
  el.querySelector<HTMLButtonElement>('[data-act=toggle]')?.addEventListener('click', () => toggleSuggestion(item));
  el.querySelector<HTMLButtonElement>('[data-act=regen]')?.addEventListener('click', () => regenerate(item));
  el.querySelector<HTMLButtonElement>('[data-act=retry]')?.addEventListener('click', () => retryActions(round, item));
  return el;
}

export function renderWidgets(el: HTMLElement) {
  // keep open <details> state across re-renders
  const open = new Set([...el.querySelectorAll('details[open]')].map((d) => d.closest('[data-key]')?.getAttribute('data-key')));
  el.innerHTML = '';
  if (!store.rounds.length) {
    el.innerHTML = `<p class="muted">Speak or type a design request, e.g. “make this a cosy reading corner” or “add a dining area by the window”.</p>`;
    return;
  }
  store.rounds.forEach((round, ri) => {
    const sec = document.createElement('section');
    sec.className = 'round';
    sec.innerHTML = `
      <div class="round-head"><img src="${round.sceneViewUrl}" alt="top view sent to the model" title="scene view sent to the model">
        <div><div class="muted small">Request ${round.id}</div><div class="round-req">“${esc(round.request)}”</div></div></div>`;
    if (round.status === 'generating') sec.insertAdjacentHTML('beforeend', `<div class="w-status"><span class="spinner"></span> generating suggestions…</div>`);
    if (round.status === 'error') sec.insertAdjacentHTML('beforeend', `<div class="err">⚠ ${esc(round.error ?? '')}</div>`);
    round.items.forEach((item, i) => {
      const c = card(round, item, i);
      c.dataset.key = `${round.id}:${i}`;
      if (open.has(c.dataset.key)) c.querySelector('details')?.setAttribute('open', '');
      sec.append(c);
    });
    if (ri > 0) sec.classList.add('older');
    el.append(sec);
  });
}
