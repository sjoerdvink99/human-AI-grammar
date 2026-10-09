// Process 1: voice creation with sliders.
//   voice_configs -[tool_1 translate]-> speaker_embeddings -[model translate]~-> speech
//   -[tool_1 modify]-> voices -[human select]-> slider_choices -[tool_2 compose]-> voice_configs (loop)
import { h, api, toast, robotImg, audioEl, requireParticipant, fmt } from '../lib.js';

const ui = { robotId: null, configId: null };

export async function createView(state) {
  const robots = state.robot_images;
  if (!ui.robotId && robots.length) ui.robotId = robots[0].id;
  const robot = robots.find((r) => r.id === ui.robotId);
  const configs = state.voice_configs.filter((c) => c.robot_id === ui.robotId);
  if (!configs.some((c) => c.id === ui.configId)) ui.configId = configs[0]?.id ?? null;
  const config = configs.find((c) => c.id === ui.configId);

  const gallery = h('div', { class: 'gallery' }, robots.map((r) => {
    const n = state.voice_configs.filter((c) => c.robot_id === r.id && c.voice).length;
    return h('button', { class: `tile ${r.id === ui.robotId ? 'selected' : ''}`, onclick: () => { ui.robotId = r.id; ui.configId = null; state.refresh(); } },
      robotImg(r, 'thumb'), h('span', {}, r.name), n ? h('span', { class: 'badge' }, `${n} voice${n > 1 ? 's' : ''}`) : null);
  }));

  return h('div', { class: 'two-col' },
    h('section', { class: 'side' },
      h('h2', {}, 'Robots'), gallery, uploadForm(state), sentencesEditor(state)),
    h('section', {},
      robot ? h('div', {},
        h('div', { class: 'row' },
          robotImg(robot, 'robot-large'),
          h('div', { class: 'grow' },
            h('h2', {}, `Voices for ${robot.name}`),
            h('p', { class: 'muted' }, 'Each voice is built over several rounds. In each round one property is varied along a slider; pick the position that fits this robot best.'),
            h('div', { class: 'row wrap' },
              configs.map((c, i) => h('button', { class: c.id === ui.configId ? 'chip on' : 'chip', onclick: () => { ui.configId = c.id; state.refresh(); } }, `Voice ${i + 1} · round ${c.round}`)),
              h('button', { class: 'primary', onclick: async () => {
                const c = await api('/api/voice-configs', { method: 'POST', body: { robot_id: robot.id } });
                ui.configId = c.id; state.refresh();
              } }, '+ New voice')))),
        config ? await configPanel(state, config) : h('p', { class: 'muted' }, 'No voice yet — start one with “+ New voice”.'))
        : h('p', {}, 'Add a robot image to begin.')));
}

function paramBars(state, params, highlight) {
  return h('div', { class: 'params' }, state.dimensions.map((d) => h('div', { class: `param ${d.key === highlight ? 'hl' : ''}` },
    h('span', { class: 'plabel' }, d.label),
    h('span', { class: 'end' }, d.low),
    h('span', { class: 'track' }, h('span', { class: 'dot', style: { left: `${((params[d.key] + 1) / 2) * 100}%` } })),
    h('span', { class: 'end' }, d.high))));
}

async function configPanel(state, config) {
  const round = await api(`/api/voice-configs/${config.id}/round`);
  const dim = state.dimensions[config.round % state.dimensions.length];
  const box = h('div', { class: 'card' });

  const header = h('div', {},
    h('h3', {}, `Round ${config.round + 1}: ${dim.label}`),
    paramBars(state, config.params, dim.key),
    config.voice ? h('div', { class: 'row' }, h('span', { class: 'muted' }, 'Current voice:'), audioEl(config.voice.audio), h('em', { class: 'muted' }, `“${config.voice.sentence}”`)) : null);

  const body = h('div', {});
  const renderGenerate = (err) => body.replaceChildren(...[
    err ? h('p', { class: 'error' }, `Generation failed: ${err}`) : null,
    h('button', { class: 'primary', onclick: generate }, err ? 'Try again' : `Generate ${state.slider_positions.length} voices along “${dim.label}”`)].filter(Boolean));

  async function generate(regenerate = false) {
    body.replaceChildren(h('div', { class: 'loading' }, h('span', { class: 'spinner' }),
      `Model is planning ${state.slider_positions.length} utterances and rendering them… (typically 15–40 s)`));
    try {
      const r = await api(`/api/voice-configs/${config.id}/round${regenerate === true ? '?regenerate=1' : ''}`, { method: 'POST' });
      renderSlider(r);
    } catch (e) { renderGenerate(e.message); }
  }

  function renderSlider(r) {
    const start = r.candidates.findIndex((c) => Math.abs(c.value - config.params[r.dimension]) < 1e-6);
    const player = h('audio', { controls: true });
    const planBox = h('pre', { class: 'plan' });
    const slider = h('input', { type: 'range', min: 0, max: r.candidates.length - 1, step: 1, value: Math.max(0, start), class: 'voice-slider' });
    const valueLabel = h('span', { class: 'muted' });
    const sync = (play) => {
      const c = r.candidates[slider.value];
      player.src = `/audio/${c.audio}`;
      if (play) player.play().catch(() => {});
      valueLabel.textContent = `${dim.label} = ${fmt(c.value)}`;
      planBox.textContent = `model plan: ${c.plan.voice}, base pitch ${c.plan.base_pitch}, ${c.plan.rate_wpm} wpm\n` +
        c.plan.segments.map((s) => `  “${s.text}” pitch ${s.pitch_offset >= 0 ? '+' : ''}${s.pitch_offset}${s.emphasis !== 'none' ? ` [${s.emphasis}]` : ''}${s.pause_after_ms ? ` +${s.pause_after_ms}ms` : ''}`).join('\n') +
        `\nembedding [${c.embedding.join(', ')}]`;
    };
    slider.addEventListener('input', () => sync(false));
    slider.addEventListener('change', () => sync(true));
    sync(false);
    body.replaceChildren(
      h('p', {}, `Sentence: “${r.sentence}” — move the slider; each position plays a different voice.`),
      h('div', { class: 'slider-row' }, h('span', {}, dim.low), slider, h('span', {}, dim.high)),
      h('div', { class: 'row' }, player, valueLabel),
      h('div', { class: 'row' },
        h('button', { class: 'primary', onclick: async () => {
          const p = requireParticipant(); if (!p) return;
          const c = r.candidates[slider.value];
          await api(`/api/voice-configs/${config.id}/choose`, { method: 'POST', body: { value: c.value, participant: p } });
          toast(`Saved ${dim.label} = ${fmt(c.value)}. Next round ready to generate.`);
          state.refresh();
        } }, 'Choose this position'),
        h('button', { onclick: () => generate(true) }, '↻ Regenerate voices')),
      h('details', {}, h('summary', {}, 'Model output for this position'), planBox));
  }

  if (round) renderSlider(round); else renderGenerate();

  const history = config.history.length ? h('details', { class: 'history' },
    h('summary', {}, `Earlier rounds (${config.history.length})`),
    h('table', {}, h('tr', {}, h('th', {}, 'Round'), h('th', {}, 'Settings before'), h('th', {}, 'Voice'), h('th', {})),
      [...config.history].reverse().map((hst) => h('tr', {},
        h('td', {}, hst.round + 1),
        h('td', { class: 'small' }, state.dimensions.map((d) => `${d.label} ${fmt(hst.params[d.key], 1)}`).join(' · ')),
        h('td', {}, hst.voice ? audioEl(hst.voice.audio) : '–'),
        h('td', {}, h('button', { onclick: async () => {
          await api(`/api/voice-configs/${config.id}/revert`, { method: 'POST', body: { round: hst.round } });
          state.refresh();
        } }, 'Revert to here')))))) : null;

  box.append(...[header, body, history].filter(Boolean));
  return box;
}

function uploadForm(state) {
  const name = h('input', { placeholder: 'Robot name' });
  const file = h('input', { type: 'file', accept: 'image/*' });
  return h('details', { class: 'setup' }, h('summary', {}, 'Add a robot image'),
    name, file,
    h('button', { onclick: async () => {
      const f = file.files[0];
      if (!f) return toast('Choose an image file', true);
      const dataUrl = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
      try { await api('/api/robot-images', { method: 'POST', body: { name: name.value || f.name, dataUrl } }); state.refresh(); }
      catch (e) { toast(e.message, true); }
    } }, 'Upload'));
}

function sentencesEditor(state) {
  const ta = h('textarea', { rows: 4, value: state.sentences.join('\n') });
  return h('details', { class: 'setup' }, h('summary', {}, `Test sentences (${state.sentences.length})`),
    h('p', { class: 'muted small' }, 'One per line. Rounds cycle through them.'), ta,
    h('button', { onclick: async () => {
      try { await api('/api/sentences', { method: 'PUT', body: { sentences: ta.value.split('\n') } }); toast('Sentences saved'); state.refresh(); }
      catch (e) { toast(e.message, true); }
    } }, 'Save'));
}
