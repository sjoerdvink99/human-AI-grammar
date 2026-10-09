// "Prepare location" view — shows every step of process 1 with its intermediate representations.
import type { SceneGraph } from '../shared/types';
import { api, el, toast } from './api';

interface Report { location: string; createdAt: string; steps: { key: string; title: string; summary: string; images?: string[] }[] }
interface PState { running: boolean; log: string[]; error?: string }

export function initPrepare(onDone: () => Promise<void>) {
  const btn = document.getElementById('btn-run-pipeline') as HTMLButtonElement;
  const log = document.getElementById('pipeline-log')!;
  const box = document.getElementById('pipeline-steps')!;

  async function render() {
    const { state, report } = await api<{ state: PState; report: Report | null }>('/api/pipeline');
    btn.disabled = state.running;
    btn.textContent = state.running ? 'Running…' : report ? 'Run pipeline again' : 'Run pipeline';
    log.textContent = state.log.join('\n') + (state.error ? `\nERROR: ${state.error}` : '');
    log.classList.toggle('hidden', !state.log.length && !state.error);
    if (!report) { box.replaceChildren(el('p', { class: 'muted' }, 'No scan processed yet.')); return state; }
    let graph: SceneGraph | null = null;
    try { graph = await api<SceneGraph>('/data/scene/scene_graph.json'); } catch { /* none */ }
    box.replaceChildren(...([
      el('p', { class: 'muted' }, `${report.location} · processed ${new Date(report.createdAt).toLocaleString()}`),
      ...report.steps.map((s) => el('div', { class: 'pstep' }, el('span', { class: 'k' }, s.key), ' — ', el('b', {}, s.title), el('div', {}, s.summary),
        s.images?.length ? el('div', { class: 'imgs' }, ...s.images.slice(0, 16).map((src) => el('img', { src: `/data/scene/${src}`, loading: 'lazy' }))) : null)),
      graph ? el('div', { class: 'pstep' }, el('span', { class: 'k' }, 'scene_graph_1'), ' — ', el('b', {}, `${graph.nodes.length} objects`),
        el('table', { class: 'graph-table' }, el('tr', {}, el('th', {}, 'id'), el('th', {}, 'label'), el('th', {}, 'bbox min'), el('th', {}, 'bbox max')),
          ...graph.nodes.map((n) => el('tr', {}, el('td', {}, n.id), el('td', {}, n.label), el('td', {}, n.bbox.min.join(', ')), el('td', {}, n.bbox.max.join(', ')))))) : null,
    ] as (HTMLElement | null)[]).filter((x): x is HTMLElement => !!x));
    return state;
  }

  btn.addEventListener('click', async () => {
    try {
      await api('/api/pipeline/run', {});
      const tick = async () => { const st = await render(); if (st.running) setTimeout(tick, 1500); else { await onDone(); toast(st.error ? 'Pipeline failed' : 'Location prepared'); } };
      tick();
    } catch (e) { toast((e as Error).message, true); }
  });
  render().catch(() => {});
}
