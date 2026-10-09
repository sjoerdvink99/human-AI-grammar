// Process 8: (scene_1 + cameras_1*) -> [human select] -> camera_choice_1 (selection record) -> [tool_1 translate] -> producer_view_1
import type { AppContext, Mode } from '../context';
import { el, section } from '../ui';
import type { MultiCamPanel } from './multicam_panel';

export function producerMode(ctx: AppContext, wall: MultiCamPanel): Mode {
  const info = el('div', { class: 'mono small' });
  const cutLog = el('ol', { class: 'eventlog mono small' });
  const choose = (i: number) => {
    if (i === ctx.cut.active) return;
    ctx.cut = { active: i, since: ctx.sim.time }; // camera_choice_1
    cutLog.prepend(el('li', {}, `${ctx.sim.time.toFixed(1)}s → ${ctx.rigs[i].name}`));
    while (cutLog.children.length > 10) cutLog.lastChild!.remove();
  };
  const keys = (e: KeyboardEvent) => {
    const n = Number(e.key);
    if (n >= 1 && n <= ctx.rigs.length) choose(n - 1);
  };
  return {
    key: 'producer',
    label: 'Producer',
    processes: 'P8',
    hint: 'You are the producer: click a camera monitor (or press 1–4) to put it on air.',
    orbitLeft: true,
    showLiveCamera: false,
    showRigs: true,
    mount(side) {
      wall.programLabel.textContent = 'producer_view_1';
      ctx.aimedRigs = ctx.rigs.map((r) => ({ ...r }));
      wall.onMonitorClick = choose;
      side.append(wall.el, section('Camera choice', el('p', { class: 'muted small' }, 'Click a monitor below or press 1–4. The red tally marks the camera on air.'), info, el('details', { open: '' }, el('summary', {}, 'Cuts'), cutLog)));
      window.addEventListener('keydown', keys);
    },
    unmount() {
      wall.onMonitorClick = null;
      window.removeEventListener('keydown', keys);
    },
    update() {
      info.textContent = `camera_choice: ${ctx.rigs[ctx.cut.active].name} · on air ${(ctx.sim.time - ctx.cut.since).toFixed(1)} s`;
    },
    render() {
      wall.render();
    },
  };
}
