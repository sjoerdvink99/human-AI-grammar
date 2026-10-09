// Process 7: (scene_1 + cameras_1* + object_events_1*) -> [tool_1 assign] -> heat_values_1* -> [tool_1 select] -> hot_object_1
//   -> [tool_1 modify] -> cameras_2* -> [tool_1 select] -> active_camera_1 -> [tool_1 translate] -> view_7
import type { AppContext, Mode } from '../context';
import { el, section, slider, button, Bars, hex } from '../ui';
import { assignHeat, hottest, aimRigs, chooseCamera, HotObject, CameraRig } from '../multicam';
import { smoothCamera } from '../camera';
import type { MultiCamPanel } from './multicam_panel';

export function heatMode(ctx: AppContext, wall: MultiCamPanel): Mode {
  let halfLife = 3;
  let minHold = 2;
  let hot: HotObject | null = null;
  const bars = new Bars();
  const log = el('ol', { class: 'eventlog mono small' });
  const info = el('div', { class: 'mono small' });
  let lastLogged = 0;

  return {
    key: 'heat',
    label: 'Auto multi-cam',
    processes: 'P7',
    hint: 'Automatic: events in the scene heat up objects; every camera re-aims at the hottest object and the best-placed camera goes live.',
    orbitLeft: true,
    showLiveCamera: false,
    showRigs: true,
    mount(side) {
      wall.programLabel.textContent = 'view_7';
      wall.onMonitorClick = null;
      side.append(
        wall.el,
        section(
          'Heat (object_events → heat_values)',
          bars.el,
          info,
          slider('Heat half-life', 0.5, 10, 0.5, halfLife, (v) => (halfLife = v), undefined, ' s').row,
          slider('Minimum shot', 0, 8, 0.5, minHold, (v) => (minHold = v), undefined, ' s').row,
          el('div', { class: 'row' }, button('Kick ball', () => ctx.sim.kickBall()), ...ctx.sim.persons.map((p) => button(`${p.name} waves`, () => ctx.sim.makeWave(p.id))), button('Lamp flickers', () => ctx.sim.pushEvent('lamp', 'custom', 3))),
          el('details', { open: '' }, el('summary', {}, 'Latest object events'), log),
        ),
      );
    },
    unmount() {
      ctx.aimedRigs = ctx.rigs.map((r) => ({ ...r }));
    },
    update(dt) {
      const now = ctx.sim.time;
      // [tool_1 assign]
      const heat = assignHeat(ctx.sim.events, now, halfLife);
      const objs = ctx.sim.objects.filter((o) => o.kind !== 'marker');
      const maxHeat = Math.max(3, ...Object.values(heat));
      // [tool_1 select] hot object
      hot = hottest(heat, hot);
      bars.update(objs.map((o) => ({ id: o.id, label: o.name, value: heat[o.id] ?? 0, max: maxHeat, color: hex(o.color), highlight: hot?.objectId === o.id })));
      // [tool_1 modify] cameras_1* -> cameras_2*
      if (hot) {
        const s = ctx.sim.subject(hot.objectId)!;
        const center: [number, number, number] = s.height ? [s.center[0], 1.2, s.center[2]] : s.center;
        const aimed = aimRigs(ctx.rigs, center, s.height ? 0.9 : s.radius);
        ctx.aimedRigs = ctx.aimedRigs.map((r, i) => ({ ...(smoothCamera(r, aimed[i], dt, 3) as CameraRig), id: r.id, name: r.name }));
        // [tool_1 select] active camera
        const pos: [number, number, number] = [s.center[0], center[1], s.center[2]];
        ctx.cut = chooseCamera(ctx.aimedRigs, pos, ctx.sim.get(hot.objectId)!.kind === 'person' ? s.heading : undefined, ctx.cut, now, minHold);
        info.textContent = `hot_object: ${ctx.sim.get(hot.objectId)!.name} (${hot.heat.toFixed(2)}) · active_camera: ${ctx.rigs[ctx.cut.active].name}`;
      } else info.textContent = 'hot_object: — (waiting for events)';
      // event log
      const evs = ctx.sim.events;
      if (evs.length && evs[evs.length - 1].t !== lastLogged) {
        lastLogged = evs[evs.length - 1].t;
        log.replaceChildren(...evs.slice(-8).reverse().map((e) => el('li', {}, `${e.t.toFixed(1)}s ${ctx.sim.get(e.objectId)?.name ?? e.objectId} · ${e.type} · w=${e.weight.toFixed(1)}`)));
      }
    },
    render() {
      wall.render();
    },
  };
}
