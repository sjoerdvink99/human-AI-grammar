// Process 1, steps 7-15: automatic generation of the sanctuary, shown as a step list with each
// intermediate representation visible as it is produced. Failed steps can be retried.
import { api } from './api.ts';
import { state } from './state.ts';
import { h } from './ui.ts';
import { equirectToCubemap, svgToEquirectCanvas } from './tools/cubemap.ts';
import { drawWaveform, toSoundwave } from './tools/audio.ts';
import { composeSanctuary } from './tools/sanctuary.ts';
import type { Soundscape } from '../../shared/types.ts';

interface Step {
  id: string;
  actor: string; // as in design.json
  title: string;
  run: () => Promise<void>;
  view: () => Node;
}

let soundscapeTask: Promise<Soundscape> | undefined;
const startSoundscape = () => (soundscapeTask ??= api.soundscape(state.p1.sound_prompt!));

function kv(obj: Record<string, unknown>): HTMLElement {
  const dl = h('dl', { class: 'kv' });
  for (const [k, v] of Object.entries(obj)) {
    let val: Node | string;
    if (Array.isArray(v) && v.every((x) => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x)))
      val = h('span', {}, ...v.map((c) => h('span', { class: 'swatch', style: `background:${c}`, title: c })));
    else if (Array.isArray(v) && v.every((x) => typeof x === 'object'))
      val = h('ul', {}, ...v.map((x) => h('li', {}, Object.values(x as object).join(' · '))));
    else if (Array.isArray(v)) val = v.join(', ');
    else if (v && typeof v === 'object') val = kv(v as Record<string, unknown>);
    else val = String(v);
    dl.append(h('dt', {}, k.replace(/_/g, ' ')), h('dd', {}, val));
  }
  return dl;
}

const STEPS: Step[] = [
  {
    id: 'scene_spec',
    actor: 'model_1 compose',
    title: 'Composing the scene',
    run: async () => {
      const p = state.p1;
      p.scene_spec = await api.compose({
        support_need: p.support_need!,
        environment_preference: p.environment_preference!,
        sound_preference: p.sound_preference!,
        companion_preference: p.companion_preference!,
      });
    },
    view: () => h('div', {}, h('h4', {}, state.p1.scene_spec!.title), kv(state.p1.scene_spec!)),
  },
  {
    id: 'skybox_prompt',
    actor: 'model_2 expand',
    title: 'Writing the skybox prompt',
    run: async () => {
      state.p1.skybox_prompt = await api.skyboxPrompt(state.p1.scene_spec!);
    },
    view: () => h('p', { class: 'prose' }, state.p1.skybox_prompt!),
  },
  {
    id: 'sound_prompt',
    actor: 'model_3 expand',
    title: 'Writing the soundscape prompt',
    run: async () => {
      state.p1.sound_prompt = await api.soundPrompt(state.p1.scene_spec!, state.p1.skybox_prompt!);
    },
    view: () => kv(state.p1.sound_prompt!),
  },
  {
    id: 'companion_choice',
    actor: 'model_4 select',
    title: 'Choosing a companion',
    run: async () => {
      const p = state.p1;
      p.companion_choice = await api.companion(p.scene_spec!, p.skybox_prompt!, p.sound_prompt!);
      // model_5 and model_6 share no inputs or outputs; start the soundscape now so it runs in parallel.
      void startSoundscape().catch(() => {});
    },
    view: () => h('span', { class: 'chip' }, state.p1.companion_choice === 'none' ? 'no companion' : state.p1.companion_choice!),
  },
  {
    id: 'skybox_hdr',
    actor: 'model_5 generate',
    title: 'Painting the 360° panorama',
    run: async () => {
      const svg = await api.skybox(state.p1.skybox_prompt!);
      state.p1.skybox_hdr = { svg, canvas: await svgToEquirectCanvas(svg) };
    },
    view: () => {
      const c = state.p1.skybox_hdr!.canvas;
      const img = h('img', { class: 'equirect', alt: 'Equirectangular panorama', src: c.toDataURL('image/jpeg', 0.85) });
      return img;
    },
  },
  {
    id: 'skybox_cubemap',
    actor: 'tool_1 translate',
    title: 'Projecting to a cubemap',
    run: async () => {
      await new Promise((r) => setTimeout(r, 20)); // let the UI paint before the heavy loop
      state.p1.skybox_cubemap = equirectToCubemap(state.p1.skybox_hdr!.canvas);
    },
    view: () => {
      // Cross layout:   . py . .  /  nx pz px nz  /  . ny . .
      const f = state.p1.skybox_cubemap!.faces;
      const grid = h('div', { class: 'cubecross' });
      const place: [keyof typeof f, number, number][] = [
        ['py', 2, 1], ['nx', 1, 2], ['pz', 2, 2], ['px', 3, 2], ['nz', 4, 2], ['ny', 2, 3],
      ];
      for (const [name, col, row] of place) {
        const img = h('img', { src: f[name].toDataURL('image/jpeg', 0.7), title: name, style: `grid-column:${col};grid-row:${row}` });
        grid.append(img);
      }
      return grid;
    },
  },
  {
    id: 'soundscape',
    actor: 'model_6 generate',
    title: 'Creating the soundscape',
    run: async () => {
      try {
        state.p1.soundscape = await startSoundscape();
      } catch (e) {
        soundscapeTask = undefined; // allow retry
        throw e;
      }
    },
    view: () => {
      const s = state.p1.soundscape!;
      const url = `data:audio/wav;base64,${s.wav_base64}`;
      return h(
        'div',
        {},
        h('audio', { controls: true, src: url }),
        h('details', {}, h('summary', {}, 'synthesis layers'), h('ul', {}, ...s.recipe.layers.map((l) => h('li', {}, `${l.type} · gain ${l.gain.toFixed(2)} · pan ${l.pan.toFixed(1)}`)))),
      );
    },
  },
  {
    id: 'soundwave',
    actor: 'tool_1 translate',
    title: 'Preparing a seamless loop',
    run: async () => {
      state.p1.soundwave = await toSoundwave(state.p1.soundscape!.wav_base64);
    },
    view: () => {
      const c = h('canvas', { class: 'wave', width: '600', height: '60' });
      drawWaveform(c, state.p1.soundwave!.peaks);
      return h('div', {}, c, h('div', { class: 'muted small' }, `${state.p1.soundwave!.buffer.duration.toFixed(1)} s loop`));
    },
  },
  {
    id: 'vr_sanctuary',
    actor: 'tool_1 compose',
    title: 'Assembling the sanctuary',
    run: async () => {
      const p = state.p1;
      p.vr_sanctuary = composeSanctuary(p.skybox_cubemap!, p.soundwave!, p.companion_choice!);
    },
    view: () => h('p', {}, 'Your sanctuary is ready.'),
  },
];

export function mountPipeline(root: HTMLElement, onReady: () => void) {
  root.replaceChildren(h('h2', {}, 'Your sanctuary'));
  const list = h('ol', { class: 'steps' });
  root.append(list);
  const rows = STEPS.map((s) => {
    const body = h('div', { class: 'step-body' });
    const status = h('span', { class: 'status' });
    const li = h('li', { class: 'step pending', 'data-id': s.id }, h('div', { class: 'step-head' }, status, h('span', { class: 'step-title' }, s.title), h('code', { class: 'actor' }, `[${s.actor}] → ${s.id}`)), body);
    list.append(li);
    return { s, li, body };
  });

  const runFrom = async (i: number) => {
    for (let k = i; k < rows.length; k++) {
      const { s, li, body } = rows[k];
      li.className = 'step running';
      body.replaceChildren(h('div', { class: 'shimmer' }));
      const t0 = performance.now();
      try {
        await s.run();
        li.className = 'step done';
        body.replaceChildren(s.view());
        li.querySelector('.actor')!.setAttribute('title', `${((performance.now() - t0) / 1000).toFixed(1)} s`);
      } catch (e) {
        li.className = 'step error';
        body.replaceChildren(
          h('p', { class: 'error-text' }, (e as Error).message),
          h('button', { class: 'primary', onclick: () => void runFrom(k) }, 'Retry this step'),
        );
        return;
      }
    }
    root.append(h('button', { class: 'primary big', onclick: onReady }, 'Enter your sanctuary'));
  };
  void runFrom(0);
}
