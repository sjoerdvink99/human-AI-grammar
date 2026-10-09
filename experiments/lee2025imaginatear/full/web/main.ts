// App shell: one AR authoring view hosting processes 2–16, plus the "Prepare location" view (process 1).
import type { Asset, ChatTurn, Idea, Job, Mode, Placement, PoseUpdate, RemovalSet, SceneGraph, Suggestion, Pose } from '../shared/types';
import { api, el, toast } from './api';
import { ARView, type Ghost } from './ar';
import { thumbnail } from './meshes';
import { voiceInput, transcribe, speechAvailable } from './speech';
import { initPrepare } from './prepare';

const S = {
  mode: 'manual' as Mode,
  graph: null as SceneGraph | null,
  assets: new Map<string, Asset>(),
  library: [] as Asset[],
  ideas: [] as Idea[],
  chat: [] as ChatTurn[],
  selectedIdea: null as Suggestion | null,
  localized: false,
  panel: null as null | 'brainstorm' | 'library' | 'inspector' | 'command' | 'graph',
  selectedObject: null as string | null, // selected_object_1 / object_to_remove_1
  pickedAsset: null as Asset | null, // selected_model_1
  job: null as Job | null,
};

const ar = new ARView(document.getElementById('viewport')!);
const panel = document.getElementById('panel')!;
const status = document.getElementById('status')!;
const hint = document.getElementById('hint')!;
const $ = (id: string) => document.getElementById(id) as HTMLButtonElement;

function setHint(t: string | null) { hint.textContent = t ?? ''; hint.classList.toggle('show', !!t); }

// ------------------------------------------------------------------ state
async function refresh() {
  const st = await api<{ sceneGraph: SceneGraph | null; ideas: Idea[]; chat: ChatTurn[]; selectedIdea: Suggestion | null }>('/api/state');
  S.graph = st.sceneGraph; S.ideas = st.ideas; S.chat = st.chat; S.selectedIdea = st.selectedIdea;
  await refreshLibrary();
  if (S.graph) ar.sync(S.graph, S.assets, S.selectedObject);
}
async function refreshLibrary() {
  S.library = await api<Asset[]>('/api/library');
  S.assets = new Map(S.library.map((a) => [a.id, a]));
}
function applyGraph(g: SceneGraph) {
  S.graph = g;
  if (S.selectedObject && !g.nodes.some((n) => n.id === S.selectedObject)) S.selectedObject = null;
  ar.sync(g, S.assets, S.selectedObject);
  if (S.panel === 'graph') renderGraphPanel();
}

function updateDock() {
  $('btn-library').disabled = !S.localized;
  $('btn-speak').disabled = !S.localized || S.mode === 'manual';
  $('btn-speak').title = S.mode === 'manual' ? 'Switch to AI-assisted or AI-decided mode to use voice commands' : !S.localized ? 'Localize first' : 'Create, retrieve, edit or remove objects by voice';
  $('btn-brainstorm').disabled = !S.graph;
  for (const id of ['brainstorm', 'library', 'command', 'graph']) $(`btn-${id === 'command' ? 'speak' : id}`).classList.toggle('active', S.panel === id);
}

function openPanel(name: typeof S.panel) {
  S.panel = name;
  if (name !== 'library') { S.pickedAsset = null; ar.setPlacing(false); setHint(null); }
  if (name !== 'command') ar.setGhosts([]);
  panel.classList.toggle('hidden', !name);
  if (name === 'brainstorm') renderBrainstorm();
  if (name === 'library') renderLibrary();
  if (name === 'inspector') renderInspector();
  if (name === 'command') renderCommand();
  if (name === 'graph') renderGraphPanel();
  if (name !== 'inspector' && S.selectedObject) { S.selectedObject = null; if (S.graph) ar.sync(S.graph, S.assets, null); }
  updateDock();
}
const header = (title: string) => el('h3', {}, title, el('button', { class: 'close', onclick: () => openPanel(null) }, '✕'));

// ------------------------------------------------------------------ mode (categorical)
document.querySelectorAll<HTMLButtonElement>('.modes button').forEach((b) => b.addEventListener('click', () => {
  S.mode = b.dataset.mode as Mode;
  document.querySelectorAll('.modes button').forEach((x) => x.classList.toggle('active', x === b));
  if (S.panel === 'brainstorm') renderBrainstorm();
  if (S.panel === 'command' && !S.job) openPanel(null);
  updateDock();
}));

// ------------------------------------------------------------------ process 2: localize (tool_7 match)
$('btn-localize').addEventListener('click', async () => {
  const b = $('btn-localize');
  b.disabled = true; status.textContent = 'Localizing… pan the phone around';
  try {
    const frames = await ar.captureFrames(); // camera_frames_1
    const r = await api<{ pose: Pose; confidence: number }>('/api/localize', { frames });
    ar.setLocalized(r.pose); // user_pose_1
    const err = ar.localizationError(r.pose);
    S.localized = true;
    status.className = 'chip ok';
    status.textContent = `📍 Localized in ${S.graph?.location ?? 'scan'} · match ${r.confidence.toFixed(2)} · drift vs. truth ${err.meters} m / ${err.degrees}°`;
    if (S.graph) ar.sync(S.graph, S.assets, null);
  } catch (e) {
    status.textContent = 'Localization failed'; toast((e as Error).message, true);
  } finally { b.disabled = false; updateDock(); }
});

// ------------------------------------------------------------------ processes 3–6: brainstorming
const NOTE_COLORS = ['#fff59d', '#ffcc80', '#c5e1a5', '#f8bbd0'];
function renderBrainstorm() {
  panel.replaceChildren(header('🗒️ Brainstorm'));
  // P3: manual sticky notes (human specify)
  const noteInput = el('textarea', { rows: 2, placeholder: 'Write an idea on a sticky note…' }) as HTMLTextAreaElement;
  const addNote = async () => {
    const text = noteInput.value.trim(); if (!text) return;
    const idea = await api<Idea>('/api/ideas', { text, color: NOTE_COLORS[S.ideas.length % NOTE_COLORS.length] });
    S.ideas.push(idea); renderBrainstorm();
  };
  noteInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addNote(); } });
  panel.append(
    el('h4', {}, 'Sticky notes'),
    el('div', { class: 'row' }, noteInput, el('button', { onclick: addNote }, 'Add')),
    el('div', { class: 'notes', style: 'margin-top:8px' }, ...S.ideas.map((i) => el('div', { class: 'note', style: `background:${i.color}` },
      el('button', { class: 'x', title: 'Remove', onclick: async () => { await api(`/api/ideas/${i.id}`, undefined, 'DELETE'); S.ideas = S.ideas.filter((x) => x.id !== i.id); renderBrainstorm(); } }, '×'),
      i.text, el('span', { class: 'src' }, i.source === 'manual' ? 'you' : 'AI-decided idea')))),
  );

  if (S.mode === 'manual') {
    panel.append(el('p', { class: 'muted' }, 'Manual mode: ideas are yours alone. Switch to AI-assisted or AI-decided to brainstorm with the AI.'));
    return;
  }
  if (S.mode === 'decided') {
    // P4: one AI-decided idea (model_5 → model_6)
    const busy = el('div', { class: 'muted' });
    panel.append(el('h4', {}, 'Ask the AI for an idea'), voiceInput('e.g. “What could make this plaza more fun for kids?”', async (request) => {
      busy.textContent = `“${request}” — Brainstorming agent is thinking…`;
      try {
        const r = await api<{ note: Idea }>('/api/brainstorm/idea', { request });
        S.ideas.push(r.note); renderBrainstorm(); toast('New idea pinned to your notes');
      } catch (e) { busy.textContent = ''; toast((e as Error).message, true); }
    }), busy);
    return;
  }
  // P5 conversational loop + P6 choose
  if (S.selectedIdea) panel.append(el('div', { class: 'pinned' }, el('b', {}, '⭐ Chosen idea: '), S.selectedIdea.title, el('div', { class: 'muted' }, S.selectedIdea.detail)));
  const chat = el('div', { class: 'chat' });
  for (const t of S.chat) {
    const b = el('div', { class: `bubble ${t.role}` }, t.text);
    for (const s of t.suggestions ?? []) {
      b.append(el('div', { class: `sugg${S.selectedIdea?.id === s.id ? ' chosen' : ''}` }, el('b', {}, s.title), s.detail,
        el('div', {}, el('button', { onclick: async () => { S.selectedIdea = await api<Suggestion>('/api/brainstorm/select', { id: s.id }); renderBrainstorm(); } }, S.selectedIdea?.id === s.id ? 'Chosen ✓' : 'Pursue this idea'))));
    }
    chat.append(b);
  }
  const busy = el('div', { class: 'muted' });
  panel.append(
    el('h4', {}, 'Brainstorm with the AI', S.chat.length ? el('button', { style: 'margin-left:8px;font-size:11px', onclick: async () => { await api('/api/brainstorm/clear', {}); S.chat = []; S.selectedIdea = null; renderBrainstorm(); } }, 'New conversation') : ''),
    chat, busy,
    voiceInput(S.chat.length ? 'Reply to refine the ideas…' : 'e.g. “Ideas for a cozy evening spot here?”', async (request) => {
      chat.append(el('div', { class: 'bubble user' }, request));
      busy.textContent = 'Brainstorming agent is thinking…';
      try { S.chat = await api<ChatTurn[]>('/api/brainstorm/chat', { request }); renderBrainstorm(); panel.scrollTop = panel.scrollHeight; }
      catch (e) { busy.textContent = ''; toast((e as Error).message, true); }
    }),
  );
}

// ------------------------------------------------------------------ process 7: library + tap to place
function renderLibrary() {
  panel.replaceChildren(header('📦 Asset library'));
  panel.append(el('p', { class: 'muted' }, S.pickedAsset ? `Selected “${S.pickedAsset.name}”. Tap a spot on the scanned surface to place it.` : 'Choose a 3D model, then tap where it should go.'));
  panel.append(el('div', { class: 'lib' }, ...S.library.map((a) => el('div', {
    class: `item${S.pickedAsset?.id === a.id ? ' sel' : ''}`,
    onclick: () => { S.pickedAsset = a; ar.setPlacing(true); setHint(`Tap to place “${a.name}”`); renderLibrary(); },
  }, el('img', { src: thumbnail(a), alt: a.name }), el('div', {}, a.name), el('span', { class: `badge${a.source === 'generated' ? ' gen' : ''}` }, a.source)))));
}

async function placeManually(point: [number, number, number]) {
  const a = S.pickedAsset!;
  const pose = ar.userPose();
  const rotationY = pose ? Math.atan2(pose.position[0] - point[0], pose.position[2] - point[2]) : 0; // face the user
  try {
    const g = await api<SceneGraph>('/api/scene/execute', { op: 'add', assetId: a.id, placement: { position: point, rotationY, scale: 1, rationale: 'manual' } });
    applyGraph(g); toast(`Placed ${a.name}`);
  } catch (e) { toast((e as Error).message, true); }
  S.pickedAsset = null; ar.setPlacing(false); setHint(null);
  if (S.panel === 'library') renderLibrary();
}

// ------------------------------------------------------------------ processes 15/16: inspector
function renderInspector() {
  const n = S.graph?.nodes.find((x) => x.id === S.selectedObject);
  if (!n || !S.graph) { openPanel(null); return; }
  const v = { x: n.position![0], y: n.position![1], z: n.position![2], rot: ((n.rotationY ?? 0) * 180) / Math.PI, scale: n.scale ?? 1 };
  const preview = () => {
    const o = ar.objects.get(n.id);
    if (o) { o.position.set(v.x, v.y, v.z); o.rotation.y = (v.rot * Math.PI) / 180; o.scale.setScalar(v.scale); }
  };
  const slider = (label: string, key: keyof typeof v, min: number, max: number, step: number) => {
    const out = el('span', {}, v[key].toFixed(2));
    const r = el('input', { type: 'range', min, max, step, value: v[key] }) as HTMLInputElement;
    r.addEventListener('input', () => { v[key] = Number(r.value); out.textContent = v[key].toFixed(2); preview(); });
    return el('div', { class: 'slider' }, label, r, out);
  };
  const b = S.graph.bounds;
  panel.replaceChildren(
    header(`✏️ ${n.label}`),
    el('div', { class: 'muted' }, n.id),
    el('h4', {}, 'Position · rotation · scale'),
    slider('x (east)', 'x', b.min[0], b.max[0], 0.05),
    slider('z (south)', 'z', b.min[2], b.max[2], 0.05),
    slider('elevation', 'y', 0, 4, 0.05),
    slider('rotation °', 'rot', -180, 180, 1),
    slider('scale', 'scale', 0.1, 4, 0.05),
    el('div', { class: 'row', style: 'margin-top:12px' },
      el('button', { class: 'primary', onclick: async () => {
        try { applyGraph(await api<SceneGraph>('/api/scene/execute', { op: 'update', id: n.id, position: [v.x, v.y, v.z], rotationY: (v.rot * Math.PI) / 180, scale: v.scale })); toast('Updated'); renderInspector(); }
        catch (e) { toast((e as Error).message, true); }
      } }, 'Apply'),
      el('button', { onclick: () => { if (S.graph) ar.sync(S.graph, S.assets, n.id); renderInspector(); } }, 'Revert'),
      el('button', { class: 'danger', style: 'margin-left:auto', onclick: async () => {
        try { applyGraph(await api<SceneGraph>('/api/scene/execute', { op: 'remove', ids: [n.id] })); toast(`Deleted ${n.label}`); openPanel(null); }
        catch (e) { toast((e as Error).message, true); }
      } }, '🗑 Delete'),
    ),
  );
}

// ------------------------------------------------------------------ processes 8–14: voice commands
const OPTION_COLORS = ['#f2b632', '#4fb3a9', '#e57ab1'];
let pollTimer = 0;

function renderCommand() {
  panel.replaceChildren(header(`🎤 ${S.mode === 'assisted' ? 'AI-assisted' : 'AI-decided'} command`));
  if (!S.job || S.job.status === 'done' || S.job.status === 'error') {
    panel.append(el('p', { class: 'muted' }, 'Ask to create a new object, place one from the library, move/rotate/scale or remove placed objects.'),
      voiceInput('e.g. “Put a giant pumpkin next to the fountain”', startCommand));
  }
  if (S.job) renderJob(S.job);
}

async function startCommand(request: string) {
  try {
    S.job = await api<Job>('/api/command', { request, mode: S.mode, pose: ar.userPose() });
    renderCommand(); poll();
  } catch (e) { toast((e as Error).message, true); }
}

function poll() {
  clearTimeout(pollTimer);
  pollTimer = window.setTimeout(async () => {
    if (!S.job) return;
    const prevStatus = S.job.status, prevSteps = JSON.stringify(S.job.steps);
    try { S.job = await api<Job>(`/api/jobs/${S.job.id}`); } catch { return; }
    const changed = prevStatus !== S.job.status || prevSteps !== JSON.stringify(S.job.steps);
    if (S.job.status === 'done' || S.job.status === 'error') {
      ar.setGhosts([]);
      await refreshLibrary();
      await refresh();
      if (S.job.status === 'done' && !S.job.error) toast('Done — scene updated');
      if (S.job.error) toast(S.job.error, S.job.status === 'error');
      if (S.panel === 'command') renderCommand();
      return;
    }
    if (changed && S.panel === 'command') renderCommand();
    poll();
  }, 900);
}

function stepOutput(o: unknown): HTMLElement | null {
  if (o === undefined || o === null) return null;
  if (typeof o === 'object' && o && 'image' in o) return el('div', {}, el('img', { src: (o as { image: string }).image }));
  return el('div', { class: 'out' }, typeof o === 'string' ? o : JSON.stringify(o, null, 1));
}

function renderJob(job: Job) {
  panel.append(el('div', { class: 'muted' }, `“${job.request}”`), el('ul', { class: 'steps' }, ...job.steps.map((s) =>
    el('li', { class: s.status }, el('span', { class: 'k' }, s.key), ' ', s.title, s.error ? el('div', { class: 'out' }, s.error) : stepOutput(s.output)))));
  if (job.status === 'running') panel.append(el('p', { class: 'muted' }, 'Working… generation can take a minute.'));
  if (job.status === 'error') panel.append(el('p', {}, `❌ ${job.error}`));
  if (job.status !== 'awaiting' || !job.awaiting) return;
  const { kind, options } = job.awaiting;
  const choose = async (body: object) => { await api(`/api/jobs/${job.id}/choose`, body); ar.setGhosts([]); S.job!.status = 'running'; S.job!.awaiting = undefined; renderCommand(); poll(); };
  const controls = el('div', { class: 'row', style: 'margin-top:8px' },
    el('button', { onclick: () => choose({ regenerate: true }) }, '↻ Regenerate'),
    el('button', { onclick: () => choose({ cancel: true }) }, 'Cancel'));
  const g = S.graph!;

  if (kind === 'mesh') {
    const metas = options as Asset[];
    panel.append(el('h4', {}, 'Choose a generated mesh'), el('div', { class: 'cands' }, ...metas.map((a, i) => el('div', { class: 'cand', onclick: () => choose({ index: i }) },
      el('div', { class: 'imgs' }, el('img', { src: a.referenceImage!, title: 'reference image' }), el('img', { src: a.foregroundImage!, title: 'foreground' })),
      el('img', { src: thumbnail(a), title: '3D mesh' }), el('div', {}, a.name)))), controls);
    return;
  }
  if (kind === 'placement') {
    const ps = options as (Placement & { assetId: string })[];
    const asset = S.assets.get(ps[0]?.assetId) ?? null;
    if (asset) ar.setGhosts(ps.map((p, i) => ({ key: String(i), asset, position: p.position, rotationY: p.rotationY, scale: p.scale, color: OPTION_COLORS[i % 3], label: String(i + 1) } as Ghost)));
    panel.append(el('h4', {}, 'Choose an arrangement (previewed in AR)'), ...ps.map((p, i) => optionCard(i, `(${p.position[0]}, ${p.position[2]}) · ${Math.round((p.rotationY * 180) / Math.PI)}° · ×${p.scale}`, p.rationale, () => choose({ index: i }))), controls);
    return;
  }
  if (kind === 'pose') {
    const us = options as PoseUpdate[];
    ar.setGhosts(us.flatMap((u, i) => {
      const n = g.nodes.find((x) => x.id === u.target_id); const a = n && S.assets.get(n.assetId!);
      return a ? [{ key: String(i), asset: a, position: u.position, rotationY: u.rotationY, scale: u.scale, color: OPTION_COLORS[i % 3], label: String(i + 1) }] : [];
    }));
    panel.append(el('h4', {}, 'Choose a new pose (previewed in AR)'), ...us.map((u, i) => optionCard(i, `${u.target_id} → (${u.position[0]}, ${u.position[2]}) · ${Math.round((u.rotationY * 180) / Math.PI)}° · ×${u.scale}`, u.rationale, () => choose({ index: i }))), controls);
    return;
  }
  const rs = options as RemovalSet[];
  panel.append(el('h4', {}, 'Choose what to remove (hover to highlight)'), ...rs.map((r, i) => {
    const c = optionCard(i, r.target_ids.join(', '), r.rationale, () => choose({ index: i }));
    c.addEventListener('mouseenter', () => ar.highlight(r.target_ids, '#e5534b', g));
    c.addEventListener('mouseleave', () => ar.highlight([], '#e5534b', g));
    return c;
  }), controls);
}

function optionCard(i: number, title: string, detail: string, onPick: () => void) {
  return el('div', { class: 'option', onclick: onPick }, el('span', { class: 'n', style: `background:${OPTION_COLORS[i % 3]}` }, String(i + 1)), el('b', {}, title), el('div', { class: 'muted' }, detail));
}

// ------------------------------------------------------------------ scene graph panel
function renderGraphPanel() {
  const g = S.graph; if (!g) return;
  panel.replaceChildren(header(`🕸️ Scene graph v${g.version}`),
    el('table', { class: 'graph-table' }, el('tr', {}, el('th', {}, 'id'), el('th', {}, 'kind'), el('th', {}, 'size (m)')),
      ...g.nodes.map((n) => el('tr', {}, el('td', {}, n.id), el('td', {}, n.kind), el('td', {}, [0, 1, 2].map((i) => (n.bbox.max[i] - n.bbox.min[i]).toFixed(1)).join('×'))))),
    el('h4', {}, `Relations (${g.edges.length})`),
    el('div', { class: 'muted' }, g.edges.slice(0, 120).map((e) => `${e.from} ${e.relation} ${e.to}`).join(' · ')));
}

// ------------------------------------------------------------------ taps on the AR view
ar.onTap = (hit) => {
  if (!S.localized) { toast('Localize first so the app knows where you are.'); return; }
  if (S.pickedAsset) { if (hit && 'point' in hit) placeManually(hit.point); return; } // P7 manual_placement
  if (hit && 'objectId' in hit) { S.selectedObject = hit.objectId; if (S.graph) ar.sync(S.graph, S.assets, hit.objectId); openPanel('inspector'); S.selectedObject = hit.objectId; ar.sync(S.graph!, S.assets, hit.objectId); }
};

// ------------------------------------------------------------------ dock
$('btn-brainstorm').addEventListener('click', () => openPanel(S.panel === 'brainstorm' ? null : 'brainstorm'));
$('btn-library').addEventListener('click', () => openPanel(S.panel === 'library' ? null : 'library'));
$('btn-graph').addEventListener('click', () => { const on = S.panel !== 'graph'; ar.setGraphVisible(on); openPanel(on ? 'graph' : null); });
$('btn-speak').addEventListener('click', async () => {
  if (S.panel !== 'command') openPanel('command');
  if (speechAvailable && (!S.job || S.job.status === 'done' || S.job.status === 'error')) {
    const t = await transcribe($('btn-speak'));
    if (t) startCommand(t);
  }
});
document.querySelectorAll<HTMLButtonElement>('.dpad button').forEach((b) => {
  const d = b.dataset.move!;
  b.addEventListener('pointerdown', () => ar.hold(d, true));
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => ar.hold(d, false));
});

// tabs
document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === b.dataset.tab));
  if (b.dataset.tab === 'author') ar.resize();
}));

// ------------------------------------------------------------------ boot
(async () => {
  initPrepare(async () => { await boot(); });
  await boot();
})();

async function boot() {
  try {
    await refresh();
    if (!S.graph) { status.textContent = 'No scanned location yet — open “Prepare location” and run the pipeline'; updateDock(); return; }
    document.getElementById('location')!.textContent = `· ${S.graph.location}`;
    const meta = await api<{ count: number }>('/data/scene/points.json');
    await ar.loadWorld('/data/scene/points.bin', meta.count);
    S.localized = false; ar.appRoot.visible = false; status.className = 'chip'; status.textContent = 'Not localized — tap 📍 Localize';
  } catch (e) { toast((e as Error).message, true); }
  updateDock();
}
