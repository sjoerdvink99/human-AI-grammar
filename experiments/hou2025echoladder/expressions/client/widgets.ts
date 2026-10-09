// [tool translate] suggestions → suggestion_widgets (visual cards).
// The cards host the human selections of processes 4 (apply), 5 (regenerate) and 6 (undo).
import type { ActionOp, ActionSet, Scene, Suggestion } from '../shared/types';
import type { UndoRecord } from '../shared/tools';

export interface SuggestionEntry {
  suggestion: Suggestion;
  status: 'translating' | 'ready' | 'error';
  actions?: ActionSet; // current version (actions_1, actions_2, …)
  history: ActionSet[]; // earlier versions, kept for reference
  error?: string;
  undo?: UndoRecord; // present while applied
  skipped?: string[];
}

export interface WidgetCallbacks {
  onApply(id: string): void; // selected_suggestion_1
  onRegenerate(id: string): void; // regenerate_target_1
  onUndo(id: string): void; // undo_target_1
  onHover(targets: string[]): void;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmt = (v: number[]) => `(${v[0].toFixed(1)}, ${v[2].toFixed(1)})`;

export function describeOp(op: ActionOp, scene: Scene): string {
  const name = (id: string) => scene.objects.find((o) => o.id === id)?.name ?? id;
  switch (op.op) {
    case 'add': return op.assetId ? `＋ add <b>${esc(op.name ?? op.description)}</b> at ${fmt(op.position)}` : `＋ add ${esc(op.description)} <span class="warn">— no matching asset</span>`;
    case 'move': return `↔ move <b>${esc(name(op.target))}</b> to ${fmt(op.position)}`;
    case 'rotate': return `⟳ rotate <b>${esc(name(op.target))}</b> to ${Math.round(op.rotationY)}°`;
    case 'scale': return `⤢ scale <b>${esc(name(op.target))}</b> ×${op.scale.toFixed(2)}`;
    case 'recolor': return `◐ recolor <b>${esc(name(op.target))}</b> <span class="swatch" style="background:${op.color}"></span>`;
    case 'remove': return `✕ remove <b>${esc(name(op.target))}</b>`;
  }
}

export function renderSuggestionWidgets(el: HTMLElement, entries: SuggestionEntry[], scene: Scene, cb: WidgetCallbacks) {
  el.innerHTML = '';
  for (const e of entries) {
    const card = document.createElement('div');
    card.className = `card ${e.undo ? 'applied' : ''}`;
    const ops = e.actions?.ops ?? [];
    card.innerHTML = `
      <div class="card-head"><span class="title">${esc(e.suggestion.title)}</span>${e.actions && e.actions.version > 1 ? `<span class="ver">v${e.actions.version}</span>` : ''}${e.undo ? '<span class="badge">applied</span>' : ''}</div>
      <div class="desc">${esc(e.suggestion.description)}</div>
      <div class="ops">${e.status === 'translating' ? '<span class="spinner"></span> preparing actions…'
        : e.status === 'error' ? `<span class="warn">${esc(e.error ?? 'failed')}</span>`
        : ops.length ? `<ul>${ops.map((o) => `<li>${describeOp(o, scene)}</li>`).join('')}</ul>` : '<span class="warn">no executable actions</span>'}</div>
      ${e.skipped?.length ? `<div class="warn small">skipped: ${e.skipped.map(esc).join('; ')}</div>` : ''}
      <div class="btns">
        <button data-a="apply" ${e.status !== 'ready' || e.undo || !ops.length ? 'disabled' : ''}>Apply</button>
        <button data-a="regen" ${e.status === 'translating' || e.undo ? 'disabled' : ''}>Regenerate</button>
        <button data-a="undo" ${e.undo ? '' : 'disabled'}>Undo</button>
      </div>`;
    card.querySelector<HTMLButtonElement>('[data-a=apply]')!.onclick = () => cb.onApply(e.suggestion.id);
    card.querySelector<HTMLButtonElement>('[data-a=regen]')!.onclick = () => cb.onRegenerate(e.suggestion.id);
    card.querySelector<HTMLButtonElement>('[data-a=undo]')!.onclick = () => cb.onUndo(e.suggestion.id);
    const targets = ops.flatMap((o) => ('target' in o ? [o.target] : []));
    card.onmouseenter = () => cb.onHover(targets);
    card.onmouseleave = () => cb.onHover([]);
    el.appendChild(card);
  }
}
