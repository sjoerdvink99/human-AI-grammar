import { describe, expect, it } from 'vitest';
import { ANIMATION_LIBRARY, poseAt } from '../shared/animations';
import { CMAS_ACTIONS } from '../shared/cmas';
import { tool1MatchAnimation, tool2SelectPlacementAndJoints } from '../shared/tools';
import { validateFeatures, validateGrade, validateHeatmap, validateMask, validatePose, validateSurfaces } from '../shared/validate';

describe('animation_library', () => {
  it('has one animation per action and grade', () => {
    for (const a of CMAS_ACTIONS) {
      expect(ANIMATION_LIBRARY.filter((x) => x.actionId === a.id)).toHaveLength(a.maxGrade + 1);
    }
  });
  it('interpolates poses within the loop', () => {
    const anim = ANIMATION_LIBRARY[0];
    const p = poseAt(anim, 0.3);
    expect(p.head).toHaveLength(2);
    expect(Number.isFinite(p.head[0])).toBe(true);
  });
});

describe('tool_1 match', () => {
  it('picks the animation for action and grade', () => {
    expect(tool1MatchAnimation('chair_rise', 3).id).toBe('chair_rise__g3');
  });
  it('falls back to the nearest grade', () => {
    expect(tool1MatchAnimation('pick_up', 7).id).toBe('pick_up__g2');
  });
});

describe('tool_2 select', () => {
  const pose = [0, 1].map((frame) => ({
    frame,
    keypoints: {
      nose: [0.3, 0.2], left_hip: [0.3, 0.55], right_hip: [0.31, 0.55], left_knee: [0.3, 0.72],
      left_ankle: [0.3, 0.9], left_wrist: [0.32, 0.5], left_shoulder: [0.3, 0.3],
    } as Record<string, [number, number]>,
  }));
  const out = tool2SelectPlacementAndJoints({
    cmasAction: 'chair_rise',
    virtualMotion: tool1MatchAnimation('chair_rise', 4),
    featureHeatmap: [{ frame: 0, box: [0.25, 0.5, 0.1, 0.1], weight: 0.9 }],
    patientMask: [{ frame: 0, polygon: [[0.25, 0.15], [0.36, 0.15], [0.36, 0.92], [0.25, 0.92]] }],
    sceneSurfaces: [{ kind: 'floor', polygon: [[0, 0.8], [1, 0.8], [1, 1], [0, 1]] }],
    patientPose: pose as never,
    aspect: 4 / 3,
  });
  it('places the virtual motion on the free side, on the floor', () => {
    expect(out.arPlacement.side).toBe('right');
    expect(out.arPlacement.anchor[0]).toBeGreaterThan(0.36);
    expect(out.arPlacement.anchor[1]).toBeGreaterThanOrEqual(0.8);
  });
  it('highlights action joints and heatmap joints', () => {
    const joints = out.jointHighlights.map((j) => j.joint);
    expect(joints).toContain('left_hip');
    expect(out.jointHighlights[0].positions.length).toBe(2);
  });
});

describe('validators', () => {
  it('clamps features and requires all names', () => {
    const f = validateFeatures({ features: { range_of_motion: 1.4, movement_completion: 0.5, speed: 0.5, smoothness: 0.5, stability: 0.5, symmetry: 0.5, trunk_compensation: 0, external_support: '0.2' } });
    expect(f.range_of_motion).toBe(1);
    expect(f.external_support).toBe(0.2);
    expect(() => validateFeatures({ features: { speed: 1 } })).toThrow();
  });
  it('enforces the grade range of the action', () => {
    expect(validateGrade('pick_up')({ grade: 2 })).toBe(2);
    expect(() => validateGrade('pick_up')({ grade: 3 })).toThrow();
  });
  it('validates spatial outputs', () => {
    expect(validateHeatmap(6)({ regions: [{ frame: 1, box: [0.1, 0.1, 0.2, 0.2], weight: 0.5 }] })).toHaveLength(1);
    expect(() => validateHeatmap(6)({ regions: [{ frame: 9, box: [0, 0, 1, 1], weight: 1 }] })).toThrow();
    expect(validateMask(2)({ masks: [{ frame: 0, polygon: [[0, 0], [1, 0], [1, 1]] }] })).toHaveLength(1);
    expect(validateSurfaces({ surfaces: [{ kind: 'carpet', polygon: [[0, 0.5], [1, 0.5], [1, 1]] }] })[0].kind).toBe('other');
    expect(() => validatePose(2)({ poses: [{ frame: 0, keypoints: { nose: [0, 0] } }] })).toThrow();
  });
});
