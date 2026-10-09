import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { parseCommand } from '../src/processes/commandParser';
import { selectActiveSpeaker } from '../src/processes/p6_speaker';
import { assignHeat, selectHotObject } from '../src/processes/p7_activity';
import { selectCamera } from '../src/processes/switching';
import { projectPoint, solveCameraPose } from '../src/processes/calibrationSolver';
import { aimAngles, applyLocks, ease, filterAlpha, fitDistance, lerpAngle, localMoveToWorld } from '../src/camera/math';
import { selectInFrame } from '../src/processes/p3_viewfinder';
import { trackPoint } from '../src/processes/p5_track';
import { sampleTrace } from '../src/processes/p11_scene3d';
import { pickMimeType } from '../src/processes/p10_video';
import { makeCamera } from '../src/camera/cameras';

const objects = [
  { id: 'alice', name: 'Alice', aliases: ['alice'] },
  { id: 'chen', name: 'Chen', aliases: ['chen'] },
  { id: 'robot', name: 'robot', aliases: ['droid'] },
  { id: 'statue', name: 'golden statue', aliases: ['statue'] },
  { id: 'red_crate', name: 'red crate', aliases: ['box'] },
  { id: 'player_1', name: 'Red one', aliases: ['red one'] },
];

describe('process 4: tool_1 extract (parseCommand)', () => {
  it('extracts the named object and verb', () => {
    expect(parseCommand('Target Alice', objects)).toMatchObject({ objectId: 'alice', verb: 'target' });
    expect(parseCommand('please look at the robot', objects)).toMatchObject({ objectId: 'robot', verb: 'target' });
    expect(parseCommand('focus on the golden statue', objects)).toMatchObject({ objectId: 'statue', verb: 'focus' });
    expect(parseCommand('frame the droid', objects)).toMatchObject({ objectId: 'robot', verb: 'frame' });
  });
  it('tolerates recognition errors', () => {
    expect(parseCommand('target chin', objects)?.objectId).toBe('chen');
  });
  it('prefers the longer exact phrase', () => {
    expect(parseCommand('follow red one', objects)?.objectId).toBe('player_1');
    expect(parseCommand('track the red crate', objects)?.objectId).toBe('red_crate');
  });
  it('returns null when nothing matches, and handles release', () => {
    expect(parseCommand('target the spaceship', objects)).toBeNull();
    expect(parseCommand('stop tracking', objects)?.verb).toBe('release');
  });
});

describe('process 6: select active speaker', () => {
  const ids = ['a', 'b', 'c'];
  it('requires the level to stay above threshold for the hold time', () => {
    let s = { current: null as string | null, candidate: null as string | null, candidateSince: 0, lastAbove: 0 };
    s = selectActiveSpeaker([0.1, 0.6, 0.1], ids, 0.3, 0, s);
    expect(s.current).toBeNull();
    s = selectActiveSpeaker([0.1, 0.6, 0.1], ids, 0.3, 0.5, s);
    expect(s.current).toBe('b');
    // short pause keeps the speaker
    s = selectActiveSpeaker([0.1, 0.1, 0.1], ids, 0.3, 1.0, s);
    expect(s.current).toBe('b');
    // long silence releases
    s = selectActiveSpeaker([0.1, 0.1, 0.1], ids, 0.3, 3, s);
    expect(s.current).toBeNull();
  });
});

describe('process 7: heat assignment and hot object', () => {
  it('adds weighted events and decays', () => {
    let heat = assignHeat(new Map(), [{ objectId: 'p1', type: 'throw', magnitude: 10, time: 0 }], 0.016, 2);
    expect(heat.get('p1')).toBeCloseTo(10);
    heat = assignHeat(heat, [], 2, 2);
    expect(heat.get('p1')).toBeCloseTo(5);
  });
  it('selects the hottest object with hysteresis', () => {
    const heat = new Map([['a', 10], ['b', 11]]);
    expect(selectHotObject(heat, null)?.objectId).toBe('b');
    expect(selectHotObject(heat, 'a')?.objectId).toBe('a');
    heat.set('b', 20);
    expect(selectHotObject(heat, 'a')?.objectId).toBe('b');
  });
});

describe('process 9: camera selection rules', () => {
  const cams = [
    makeCamera({ id: 'c1', name: '1', color: '#fff', position: { x: 0, y: 0, z: 0 } }),
    makeCamera({ id: 'c2', name: '2', color: '#fff', position: { x: 10, y: 0, z: 0 }, targetId: 'ball', targetChangedAt: 5 }),
    makeCamera({ id: 'c3', name: '3', color: '#fff', position: { x: 20, y: 0, z: 0 }, targetId: 'p1', targetChangedAt: 9 }),
  ];
  const ctx = { heat: new Map([['ball', 3], ['p1', 7]]), programId: 'c1', now: 10, focus: { x: 11, y: 0, z: 0 } };
  it('round-robin cycles', () => expect(selectCamera('round-robin', cams, ctx)?.cameraId).toBe('c2'));
  it('proximity picks the closest', () => expect(selectCamera('proximity', cams, ctx)?.cameraId).toBe('c2'));
  it('recent target change', () => expect(selectCamera('recent-target', cams, ctx)?.cameraId).toBe('c3'));
  it('heat of the target', () => expect(selectCamera('heat', cams, ctx)?.cameraId).toBe('c3'));
});

describe('process 12: three-point calibration solver', () => {
  it('recovers a pose that reprojects the three points', () => {
    const truth = { position: { x: 2, y: 1.6, z: 5 }, yaw: 0.3, pitch: -0.15, roll: 0.02 };
    const world = [{ x: 0, y: 0, z: 0 }, { x: 1.5, y: 1, z: -1 }, { x: -1, y: 0.5, z: -2 }];
    const pairs = world.map((w) => {
      const p = projectPoint(truth, 50, 16 / 9, w);
      expect(p.behind).toBe(false);
      return { image: { u: p.u, v: p.v }, world: w };
    });
    const { rms, pose } = solveCameraPose(pairs, 50, 16 / 9);
    expect(rms).toBeLessThan(1e-4);
    for (const w of world) expect(projectPoint(pose, 50, 16 / 9, w).behind).toBe(false);
  });
});

describe('camera math (process 1, 3, 5)', () => {
  it('aims along -Z at yaw 0', () => {
    expect(aimAngles({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -5 }).yaw).toBeCloseTo(0);
    expect(aimAngles({ x: 0, y: 0, z: 0 }, { x: -5, y: 0, z: 0 }).yaw).toBeCloseTo(Math.PI / 2);
    expect(aimAngles({ x: 0, y: 0, z: 0 }, { x: 0, y: 5, z: -5 }).pitch).toBeCloseTo(Math.PI / 4);
  });
  it('aim angles agree with three.js lookAt', () => {
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(1, 2, 3);
    const target = new THREE.Vector3(-4, 0.5, -2);
    const a = aimAngles(cam.position, target);
    cam.rotation.set(a.pitch, a.yaw, 0, 'YXZ');
    const dir = cam.getWorldDirection(new THREE.Vector3());
    expect(dir.dot(target.clone().sub(cam.position).normalize())).toBeCloseTo(1, 5);
  });
  it('locks zero locked axes', () => {
    const r = applyLocks({ x: 1, y: 1, z: 1 }, { yaw: 1, pitch: 1, roll: 1 }, { x: true, y: false, z: false, yaw: false, pitch: true, roll: true });
    expect(r.move).toEqual({ x: 0, y: 1, z: 1 });
    expect(r.rotate).toEqual({ yaw: 1, pitch: 0, roll: 0 });
  });
  it('local forward move follows yaw', () => {
    const w = localMoveToWorld({ x: 0, y: 0, z: 1 }, Math.PI / 2);
    expect(w.x).toBeCloseTo(-1);
    expect(w.z).toBeCloseTo(0);
  });
  it('filters, easing, angles, framing', () => {
    expect(filterAlpha(0, 1 / 60)).toBeGreaterThan(filterAlpha(1, 1 / 60));
    expect(ease(0.5, 1)).toBeCloseTo(0.5);
    expect(ease(0.25, 1)).toBeLessThan(0.25);
    expect(lerpAngle(3, -3, 0.5)).toBeCloseTo(Math.PI, 1);
    expect(fitDistance(1, 60, 16 / 9)).toBeGreaterThan(2);
  });
  it('selects objects inside the frame', () => {
    const pts = [
      { id: 'in', ndc: { x: 0.1, y: 0.1, z: 0.5 } },
      { id: 'out', ndc: { x: 0.9, y: 0.1, z: 0.5 } },
      { id: 'behind', ndc: { x: 0.1, y: 0.1, z: 1.5 } },
    ];
    expect(selectInFrame(pts, { x0: 0.5, y0: -0.5, x1: -0.5, y1: 0.5 })).toEqual(['in']);
  });
  it('track interpolation hits the end points', () => {
    const pts = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(5, 1, 0), new THREE.Vector3(5, 1, 5)];
    expect(trackPoint(pts, 0).distanceTo(pts[0])).toBeLessThan(1e-6);
    expect(trackPoint(pts, 1).distanceTo(pts[2])).toBeLessThan(1e-6);
  });
});

describe('process 10/11 helpers', () => {
  it('prefers MP4', () => {
    expect(pickMimeType((t) => t.startsWith('video/mp4'))).toContain('mp4');
    expect(pickMimeType((t) => t === 'video/webm')).toBe('video/webm');
  });
  it('interpolates traces', () => {
    const frames = [
      { t: 0, objects: { a: [0, 0, 0, 0, 0, 0, 1] as [number, number, number, number, number, number, number] } },
      { t: 1, objects: { a: [2, 0, 0, 0, 0, 0, 1] as [number, number, number, number, number, number, number] } },
    ];
    expect(sampleTrace(frames, 0.5).a[0]).toBeCloseTo(1);
    expect(sampleTrace(frames, 5).a[0]).toBe(2);
  });
});
