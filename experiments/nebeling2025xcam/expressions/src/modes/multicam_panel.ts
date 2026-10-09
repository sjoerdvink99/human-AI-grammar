// Shared multi-camera monitor wall: cameras* previews + program output (view_7 / producer_view_1 / producer_view_2).
import type { AppContext } from '../context';
import { el, section } from '../ui';

export class MultiCamPanel {
  el: HTMLElement;
  monitors: HTMLCanvasElement[];
  program = el('canvas', { class: 'view16x9' });
  programLabel = el('span', { class: 'viewlabel' }, 'program');
  onMonitorClick: ((i: number) => void) | null = null;
  private tiles: HTMLElement[];

  constructor(private ctx: AppContext) {
    this.monitors = ctx.rigs.map(() => el('canvas', { class: 'view16x9' }));
    this.tiles = this.monitors.map((c, i) => {
      const t = el('div', { class: 'monitor' }, c, el('span', { class: 'viewlabel' }, `${i + 1} · ${ctx.rigs[i].name}`));
      t.addEventListener('click', () => this.onMonitorClick?.(i));
      return t;
    });
    this.el = el('div', {}, section('Program output', el('div', { class: 'viewwrap program' }, this.program, this.programLabel)), section('Cameras', el('div', { class: 'monitors' }, ...this.tiles)));
  }

  render() {
    const { ctx } = this;
    ctx.rigCams.forEach((cam, i) => {
      ctx.renderer.render(ctx.sim.scene, cam, this.monitors[i]);
      this.tiles[i].classList.toggle('live', i === ctx.cut.active);
    });
    ctx.renderer.render(ctx.sim.scene, ctx.rigCams[ctx.cut.active], this.program);
  }
}
