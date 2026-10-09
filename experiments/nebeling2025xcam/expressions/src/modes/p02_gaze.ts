// Process 2: (scene_1 + camera_1) -> [human select] -> gaze_target_1 (selection spatial) -> [tool_1 modify] -> camera_3 -> [tool_1 translate] -> view_2
import * as THREE from 'three';
import type { AppContext, Mode } from '../context';
import { toHelperLayer } from '../context';
import type { CameraPanel } from '../ui';
import { el, section, slider, checkbox } from '../ui';
import { lookAtPoint } from '../camera';
import { GoalFollower } from './common';
import type { Vec3 } from '../state';

/** gaze_target: selection spatial */
interface GazeTarget {
  point: Vec3;
  objectId: string | null;
}

export function gazeMode(ctx: AppContext, panel: CameraPanel): Mode {
  const follower = new GoalFollower(ctx, 3);
  let gaze: GazeTarget | null = null;
  let dwellMs = 600;
  let follow = true;
  let dwellStart = 0;
  let dwellPos: { x: number; y: number } | null = null;
  let pointer: PointerEvent | null = null;
  const marker = toHelperLayer(new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), new THREE.MeshBasicMaterial({ color: 0x00e5ff })));
  const ring = toHelperLayer(new THREE.Mesh(new THREE.RingGeometry(0.15, 0.3, 32), new THREE.MeshBasicMaterial({ color: 0x00e5ff, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })));
  marker.visible = ring.visible = false;
  ctx.helpers.add(marker, ring);
  const info = el('div', { class: 'mono small' }, 'No gaze target yet.');
  const dwellBar = el('div', { class: 'dwell' }, el('div', { class: 'fill' }));

  function setGaze(hit: { point: THREE.Vector3; objectId: string | null }) {
    gaze = { point: [hit.point.x, hit.point.y, hit.point.z], objectId: hit.objectId };
    if (gaze.objectId) {
      // look at the centre of the gazed object (a head for persons)
      const o = ctx.sim.get(gaze.objectId)!;
      const p = o.root.position;
      gaze.point = [p.x, o.kind === 'person' ? 1.45 : Math.max(0.3, o.height / 2), p.z];
    }
    follower.setGoal(lookAtPoint(ctx.camera.live, gaze.point), 'P2 gaze');
    const name = gaze.objectId ? ctx.sim.get(gaze.objectId)!.name : 'floor';
    info.textContent = `gaze_target: ${name} @ (${gaze.point.map((n) => n.toFixed(2)).join(', ')})`;
  }

  return {
    key: 'gaze',
    label: 'Gaze',
    processes: 'P2',
    hint: 'Look around the scene view with the pointer: rest it on something (dwell) or click it, and the camera turns to look there. Right-drag to orbit.',
    orbitLeft: false,
    mount(side) {
      panel.label.textContent = 'view_2';
      side.append(
        panel.el,
        section(
          'Gaze selection',
          el('p', { class: 'muted small' }, 'The pointer stands in for the director\'s gaze in the scene view. The camera keeps its position and pans/tilts to the gazed point.'),
          slider('Dwell time', 200, 2000, 50, dwellMs, (v) => (dwellMs = v), undefined, ' ms').row,
          checkbox('Keep following a gazed object while it moves', follow, (v) => (follow = v)).row,
          dwellBar,
          info,
        ),
      );
    },
    unmount() {
      marker.visible = ring.visible = false;
      follower.stop();
    },
    overview: {
      move(e) {
        pointer = e;
        if (!dwellPos || Math.hypot(e.clientX - dwellPos.x, e.clientY - dwellPos.y) > 8) {
          dwellPos = { x: e.clientX, y: e.clientY };
          dwellStart = performance.now();
        }
      },
      click(e) {
        const hit = ctx.pick(e);
        if (hit) setGaze(hit);
        dwellStart = Infinity;
      },
      leave() {
        pointer = null;
        dwellPos = null;
      },
    },
    update(dt) {
      const fill = dwellBar.firstElementChild as HTMLElement;
      if (pointer && dwellPos && e2(dwellStart)) {
        const p = (performance.now() - dwellStart) / dwellMs;
        fill.style.width = `${Math.min(100, p * 100)}%`;
        if (p >= 1) {
          const hit = ctx.pick(pointer);
          if (hit) setGaze(hit);
          dwellStart = Infinity;
        }
      } else fill.style.width = '0%';
      if (gaze && follow && gaze.objectId) {
        const o = ctx.sim.get(gaze.objectId)!;
        const p = o.root.position;
        gaze.point = [p.x, o.kind === 'person' ? 1.45 : Math.max(0.3, o.height / 2), p.z];
        follower.setGoal(lookAtPoint(ctx.camera.live, gaze.point));
      }
      if (gaze) {
        marker.visible = ring.visible = true;
        marker.position.set(...gaze.point);
        ring.position.set(gaze.point[0], 0.02, gaze.point[2]);
        ring.rotation.x = -Math.PI / 2;
      }
      follower.update(dt);
    },
    render() {
      panel.render();
    },
  };
}

const e2 = (t: number) => Number.isFinite(t);
