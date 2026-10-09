// Process 5: (scene_1 + camera_1) -> [human specify] -> camera_path_1 (instruction spatial) -> [tool_1 execute] -> camera_6 -> [tool_1 translate] -> view_5
import * as THREE from 'three';
import type { AppContext, Mode } from '../context';
import { toHelperLayer } from '../context';
import type { CameraPanel } from '../ui';
import { el, section, slider, select, button, checkbox } from '../ui';
import type { CameraRecord, Vec3 } from '../state';

/** camera_path: instruction spatial */
export interface CameraPath {
  waypoints: Vec3[];
  lookAt: string; // object id, 'center' or 'ahead'
  duration: number; // s
  fov: number;
  loop: boolean;
}

/** [tool_1 execute]: sample the path at u∈[0,1]. */
export function samplePath(path: CameraPath, u: number, lookPoint: (id: string) => Vec3 | null): CameraRecord {
  const pts = path.waypoints.map((p) => new THREE.Vector3(...p));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const p = curve.getPointAt(u);
  let target: Vec3;
  if (path.lookAt === 'ahead') {
    const q = curve.getPointAt(Math.min(1, u + 0.02));
    const d = q.clone().sub(p);
    if (d.lengthSq() < 1e-8) d.copy(curve.getTangentAt(u));
    target = [p.x + d.x * 50, p.y + d.y * 50, p.z + d.z * 50];
  } else target = lookPoint(path.lookAt) ?? [0, 1, 0];
  return { position: [p.x, p.y, p.z], target, fov: path.fov, roll: 0 };
}

export function pathMode(ctx: AppContext, panel: CameraPanel): Mode {
  const path: CameraPath = { waypoints: [], lookAt: 'center', duration: 10, fov: 45, loop: false };
  let height = 1.7;
  let playing = false;
  let u = 0;
  const group = toHelperLayer(new THREE.Group());
  ctx.helpers.add(group);
  const info = el('div', { class: 'small mono' });
  const progress = el('progress', { max: '1', value: '0' });

  function redraw() {
    group.clear();
    path.waypoints.forEach((w, i) => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), new THREE.MeshBasicMaterial({ color: i === 0 ? 0x44ff88 : 0xffcc00 }));
      s.position.set(...w);
      const stem = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(w[0], 0, w[2]), new THREE.Vector3(...w)]), new THREE.LineBasicMaterial({ color: 0xffcc00, transparent: true, opacity: 0.5 }));
      group.add(s, stem);
    });
    if (path.waypoints.length >= 2) {
      const curve = new THREE.CatmullRomCurve3(path.waypoints.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(120)), new THREE.LineBasicMaterial({ color: 0xffcc00 })));
    }
    toHelperLayer(group);
    info.textContent = `camera_path: ${path.waypoints.length} waypoints · look at ${path.lookAt} · ${path.duration}s`;
  }
  const lookPoint = (id: string): Vec3 | null => {
    if (id === 'center') return [0, 1, 0];
    const o = ctx.sim.get(id);
    if (!o) return null;
    const p = o.root.position;
    return [p.x, o.kind === 'person' ? 1.4 : Math.max(0.3, o.height / 2), p.z];
  };
  const lookOptions: [string, string][] = [
    ['center', 'Scene centre'],
    ['ahead', 'Along the path'],
    ...ctx.sim.objects.filter((o) => o.kind !== 'marker').map((o) => [o.id, o.name] as [string, string]),
  ];
  function play() {
    if (path.waypoints.length < 2) {
      info.textContent = 'Add at least two waypoints by clicking on the floor.';
      return;
    }
    u = 0;
    playing = true;
  }
  redraw();

  return {
    key: 'path',
    label: 'Camera path',
    processes: 'P5',
    hint: 'Click on the floor to place waypoints (at the chosen height), then press Play to fly the camera along the path. Drag to orbit.',
    orbitLeft: true,
    mount(side) {
      panel.label.textContent = 'view_5';
      group.visible = true;
      side.append(
        panel.el,
        section(
          'Camera path',
          slider('Waypoint height', 0.3, 8, 0.1, height, (v) => (height = v), undefined, ' m').row,
          select('Look at', lookOptions, path.lookAt, (v) => ((path.lookAt = v), redraw())).row,
          slider('Duration', 2, 40, 1, path.duration, (v) => ((path.duration = v), redraw()), undefined, ' s').row,
          slider('Lens fov', 15, 90, 1, path.fov, (v) => (path.fov = v), undefined, '°').row,
          checkbox('Loop', path.loop, (v) => (path.loop = v)).row,
          el(
            'div',
            { class: 'row' },
            button('▶ Play', play, 'primary'),
            button('■ Stop', () => {
              playing = false;
              ctx.camera.commit('P5 path (stopped)');
            }),
            button('Undo point', () => (path.waypoints.pop(), redraw())),
            button('Clear', () => ((path.waypoints = []), redraw())),
          ),
          progress,
          info,
        ),
      );
    },
    unmount() {
      group.visible = false;
      if (playing) ctx.camera.commit('P5 path (stopped)');
      playing = false;
    },
    overview: {
      click(e) {
        const hit = ctx.pick(e);
        if (!hit) return;
        path.waypoints.push([hit.point.x, height, hit.point.z]);
        redraw();
      },
    },
    update(dt) {
      if (!playing) return;
      u += dt / path.duration;
      if (u >= 1) {
        if (path.loop) u -= 1;
        else {
          u = 1;
          playing = false;
        }
      }
      ctx.camera.set(samplePath(path, u, lookPoint));
      progress.value = u;
      if (!playing) ctx.camera.commit('P5 path');
    },
    render() {
      panel.render();
    },
  };
}
