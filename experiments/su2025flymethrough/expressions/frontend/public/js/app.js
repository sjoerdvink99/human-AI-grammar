import { ctx, api, refresh, toast, onState } from './api.js';
import * as reconstruct from './reconstruct.js';
import * as annotate from './annotate.js';
import * as locate from './locate.js';
import * as map from './map.js';

const $ = (id) => document.getElementById(id);

function showTab(name) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${name}`));
  location.hash = name;
  if (name === 'map') map.show();
}

async function loadProjects() {
  const list = await api('/api/projects');
  $('project-select').innerHTML = '<option value="">— no project —</option>' +
    list.map((p) => `<option value="${p.id}">${p.name} · ${p.id.slice(0, 13)}</option>`).join('');
  $('project-select').value = ctx.pid || '';
  return list;
}

async function selectProject(pid) {
  ctx.pid = pid || null;
  localStorage.setItem('systemx.pid', ctx.pid || '');
  await loadProjects();
  await refresh();
  if (ctx.pid) { reconstruct.resumeJobs(); locate.resumeJobs(); }
}

onState((s) => {
  const done = s?.reconstruction?.status === 'done';
  document.querySelector('[data-tab=annotate]').disabled = !done;
  document.querySelector('[data-tab=locate]').disabled = !done;
  document.querySelector('[data-tab=map]').disabled = !s?.locate;
});

reconstruct.init({ selectProject });
annotate.init();
locate.init();
map.init();
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
$('project-select').addEventListener('change', (e) => selectProject(e.target.value));

(async () => {
  try {
    const list = await loadProjects();
    const saved = localStorage.getItem('systemx.pid');
    await selectProject(list.some((p) => p.id === saved) ? saved : list[0]?.id);
    const tab = location.hash.slice(1);
    const btn = document.querySelector(`[data-tab="${tab}"]`);
    if (btn && !btn.disabled) showTab(tab);
  } catch (e) { toast(e.message, true); }
})();
