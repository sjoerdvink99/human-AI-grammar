import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { parseVoiceCommand } from '../src/voice';
import { selectActiveSpeaker } from '../src/speaker';
import { assignHeat, hottest, aimRigs, chooseCamera, ruleBasedCut, DEFAULT_RIGS, DEFAULT_RULES } from '../src/multicam';
import { extractTraces } from '../src/traces';
import { poseFromHomography } from '../src/calibrate';
import { applyManualControls, ZERO_CONTROLS, shotFor } from '../src/camera';
import { INITIAL_CAMERA } from '../src/state';

const objs = [
  { id: 'alice', aliases: ['alice'], kind: 'person' },
  { id: 'bob', aliases: ['bob'], kind: 'person' },
  { id: 'ball', aliases: ['ball'], kind: 'prop' },
];

describe('voice extract', () => {
  it('parses target, shot, angle', () => {
    const t = parseVoiceCommand('Give me a close-up of Alice from above', objs)!;
    expect(t.targets).toEqual(['alice']);
    expect(t.shot).toBe('close');
    expect(t.angle).toBe('high');
  });
  it('group and follow-up without subject', () => {
    const t = parseVoiceCommand('wide shot of everyone', objs)!;
    expect(t.targets).toEqual(['alice', 'bob']);
    const t2 = parseVoiceCommand('now from behind', objs, t)!;
    expect(t2.targets).toEqual(['alice', 'bob']);
    expect(t2.side).toBe('back');
  });
  it('returns null when nothing understood', () => {
    expect(parseVoiceCommand('hello there', objs)).toBeNull();
  });
});

describe('active speaker', () => {
  it('switches after hold time only', () => {
    let s = selectActiveSpeaker({ alice: 0.6, bob: 0.1 }, { personId: null, since: 0 }, 1);
    expect(s.personId).toBe('alice');
    s = selectActiveSpeaker({ alice: 0.1, bob: 0.7 }, s, 1.5);
    expect(s.personId).toBe('alice');
    s = selectActiveSpeaker({ alice: 0.1, bob: 0.7 }, s, 3);
    expect(s.personId).toBe('bob');
  });
});

describe('multi-camera', () => {
  it('assigns heat and picks the hottest object', () => {
    const heat = assignHeat(
      [
        { objectId: 'ball', type: 'bounce', weight: 2, t: 9 },
        { objectId: 'alice', type: 'wave', weight: 2, t: 2 },
      ],
      10,
    );
    expect(heat.ball).toBeGreaterThan(heat.alice);
    expect(hottest(heat, null)!.objectId).toBe('ball');
  });
  it('aims every rig at the subject and picks the frontal one', () => {
    const rigs = aimRigs(DEFAULT_RIGS, [0, 1, 5], 0.5);
    rigs.forEach((r) => expect(r.target).toEqual([0, 1, 5]));
    // subject faces +z => south camera (cam3) sees the face
    const st = chooseCamera(rigs, [0, 1, 5], 0, { active: 0, since: 0 }, 10);
    expect(rigs[st.active].id).toBe('cam3');
  });
  it('rule-based cut respects min/max shot length', () => {
    const things = [{ id: 'alice', position: [0, 1, 0] as [number, number, number] }];
    const s0 = { active: 0, since: 0 };
    expect(ruleBasedCut(DEFAULT_RIGS, things, { ...DEFAULT_RULES, strategy: 'cycle' }, s0, 1)).toBe(s0);
    const s1 = ruleBasedCut(DEFAULT_RIGS, things, { ...DEFAULT_RULES, strategy: 'cycle' }, s0, 9);
    expect(s1.active).not.toBe(0);
  });
});

describe('traces', () => {
  it('extracts per-object polylines', () => {
    const tr = extractTraces([
      { t: 0, pos: { a: [0, 0] } },
      { t: 1, pos: { a: [1, 0] } },
      { t: 2, pos: { a: [1, 0] } },
    ]);
    expect(tr[0].points.length).toBe(2);
    expect(tr[0].length).toBeCloseTo(1);
  });
});

describe('camera ops', () => {
  it('manual controls with zero offsets keep the camera', () => {
    const c = applyManualControls(INITIAL_CAMERA, { ...ZERO_CONTROLS, fov: INITIAL_CAMERA.fov });
    c.position.forEach((x, i) => expect(x).toBeCloseTo(INITIAL_CAMERA.position[i]));
  });
  it('front shot places camera in front of a person', () => {
    const c = shotFor({ center: [0, 0, 0], radius: 0.4, heading: 0, height: 1.7 }, 'medium', 'eye', 'front');
    expect(c.position[2]).toBeGreaterThan(0);
  });
});

describe('calibration', () => {
  it('recovers a camera pose from four floor markers', () => {
    const W = 640, H = 480, fov = 55;
    const cam = new THREE.PerspectiveCamera(fov, W / H, 0.1, 100);
    cam.position.set(3, 4, 9);
    cam.lookAt(0.5, 0, 0);
    cam.updateMatrixWorld();
    const world: [number, number][] = [[-4, -4], [4, -4], [4, 4], [-4, 4]];
    const pts = world.map(([x, z]) => {
      const p = new THREE.Vector3(x, 0, z).project(cam);
      return { world: [x, z] as [number, number], image: [((p.x + 1) / 2) * W, ((1 - p.y) / 2) * H] as [number, number] };
    });
    const pose = poseFromHomography(pts, W, H, fov);
    expect(pose.position[0]).toBeCloseTo(3, 3);
    expect(pose.position[1]).toBeCloseTo(4, 3);
    expect(pose.position[2]).toBeCloseTo(9, 3);
    const q = new THREE.Quaternion(...pose.quaternion);
    expect(q.angleTo(cam.quaternion)).toBeLessThan(1e-3);
    expect(pose.reprojectionError).toBeLessThan(1e-3);
  });
});
