// Process 8: robot_images + voice_configs -[human select]-> selected_robot -[tool_3 match]-> visual candidates
// Process 9: perceptual_factors + image_ratings + voice_configs -[human specify]-> target_profile
//            -[tool_3 match]-> profile candidates
import { h, api, toast, robotImg, audioEl, imageFeatures, fmt } from '../lib.js';

const ui = { robotId: null, target: null, nFactors: '' };

function candidateList(state, matches, label) {
  if (!matches.length) return h('p', { class: 'muted' }, 'No voices available to match — create voices in tab 1.');
  return h('table', { class: 'candidates' },
    h('tr', {}, h('th', {}, 'voice made for'), h('th', {}, label), h('th', {}, 'voice'), h('th', {}, 'settings')),
    matches.map((m) => h('tr', {},
      h('td', {}, m.robot ? h('div', { class: 'row' }, robotImg(m.robot, 'thumb'), m.robot.name) : '?'),
      h('td', {}, h('div', { class: 'simbar' }, h('div', { style: { width: `${Math.max(0, m.similarity) * 100}%` } })), fmt(m.similarity)),
      h('td', {}, audioEl(m.config.voice.audio)),
      h('td', { class: 'small muted' }, state.dimensions.map((d) => `${d.label} ${fmt(m.config.params[d.key], 1)}`).join(' · ')))));
}

async function ensureFeatures(state) {
  const have = new Set(state.has_features);
  for (const r of state.robot_images) {
    if (have.has(r.id)) continue;
    const features = await imageFeatures(`/images/${r.file}`);
    await api(`/api/robot-images/${r.id}/features`, { method: 'POST', body: { features } });
  }
}

export async function matchVisualView(state) {
  const result = h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Select a robot to find voices made for robots that look similar.'));
  const run = async (robot) => {
    ui.robotId = robot.id;
    gallery.querySelectorAll('.tile').forEach((t) => t.classList.toggle('selected', t.dataset.id === robot.id));
    result.replaceChildren(h('div', { class: 'loading' }, h('span', { class: 'spinner' }), 'Matching…'));
    try {
      await ensureFeatures(state);
      const matches = await api('/api/match/visual', { method: 'POST', body: { robot_id: robot.id } });
      result.replaceChildren(h('h3', {}, `Voices for robots that look like ${robot.name}`), candidateList(state, matches, 'visual similarity'));
    } catch (e) { result.replaceChildren(h('p', { class: 'error' }, e.message)); }
  };
  const gallery = h('div', { class: 'gallery wide' }, state.robot_images.map((r) =>
    h('button', { class: 'tile', 'data-id': r.id, onclick: () => run(r) }, robotImg(r, 'thumb'), h('span', {}, r.name))));
  const view = h('div', {}, h('h2', {}, 'Match a voice by appearance'), gallery, result);
  const prev = state.robot_images.find((r) => r.id === ui.robotId);
  if (prev) run(prev);
  return view;
}

export async function matchProfileView(state) {
  const head = h('div', {}, h('h2', {}, 'Match a voice to a target perceptual profile'),
    h('p', { class: 'muted' }, 'Describe how the robot should come across on each perceptual factor; voices made for robots closest to that profile are proposed.'));
  let f;
  try { f = await api(`/api/factors${ui.nFactors ? `?n=${ui.nFactors}` : ''}`); }
  catch (e) { return h('div', {}, head, h('p', { class: 'error' }, `Perceptual factors are not available yet: ${e.message}`)); }
  if (!ui.target || ui.target.length !== f.factors.length) ui.target = f.factors.map(() => 0);

  const result = h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Set a target and press “Find voices”.'));
  const sliders = f.factors.map((fac, i) => {
    const vals = f.scores.map((s) => s.values[i]);
    const lo = Math.min(...vals, -1), hi = Math.max(...vals, 1);
    const out = h('span', { class: 'mono' }, fmt(ui.target[i]));
    const neg = f.loadings.filter((l) => l.values[i] < -0.4).map((l) => l.attribute);
    const pos = f.loadings.filter((l) => l.values[i] > 0.4).map((l) => l.attribute);
    const input = h('input', { type: 'range', min: lo, max: hi, step: 0.01, value: ui.target[i], oninput: () => { ui.target[i] = Number(input.value); out.textContent = fmt(ui.target[i]); } });
    return h('div', { class: 'slider-row factor' },
      h('strong', {}, fac.id), h('span', { class: 'end small' }, neg.length ? neg.join(', ') : `less ${fac.name}`),
      input, h('span', { class: 'end small' }, pos.length ? pos.join(', ') : fac.name), out);
  });
  const find = async () => {
    result.replaceChildren(h('div', { class: 'loading' }, h('span', { class: 'spinner' }), 'Matching…'));
    try {
      const r = await api('/api/match/profile', { method: 'POST', body: { target: ui.target, n_factors: ui.nFactors || undefined } });
      result.replaceChildren(h('h3', {}, 'Closest voices'), candidateList(state, r.matches, 'profile similarity'));
    } catch (e) { result.replaceChildren(h('p', { class: 'error' }, e.message)); toast(e.message, true); }
  };
  return h('div', {}, head,
    h('div', { class: 'card' }, h('h3', {}, 'Target profile'), sliders, h('button', { class: 'primary', onclick: find }, 'Find voices')),
    result);
}
