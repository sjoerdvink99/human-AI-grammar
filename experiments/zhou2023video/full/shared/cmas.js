// cmas_action: the standardized CMAS (Childhood Myositis Assessment Scale) actions
// supported by this system, with each action's grade scale and per-grade criteria.
// Criteria wording is a simplified paraphrase for decision support, not the official manual.

export const CMAS_ACTIONS = {
  head_elevation: {
    label: 'Head elevation (neck flexion)',
    maxGrade: 4,
    criteria: [
      'Unable to lift head off the surface',
      'Lifts head briefly (< 10 s)',
      'Holds head up 10–29 s',
      'Holds head up 30–59 s',
      'Holds head up ≥ 60 s',
    ],
  },
  leg_raise: {
    label: 'Leg raise / touch object',
    maxGrade: 2,
    criteria: [
      'Unable to lift leg off the surface',
      'Clears the surface but cannot touch the object',
      'Raises leg high enough to touch the object',
    ],
  },
  supine_to_sit: {
    label: 'Supine to sit',
    maxGrade: 3,
    criteria: [
      'Unable to sit up without help',
      'Sits up with much difficulty, uses arms and rolls',
      'Sits up with some difficulty or slowly',
      'Sits up with no difficulty',
    ],
  },
  arm_raise: {
    label: 'Arm raise / straighten',
    maxGrade: 3,
    criteria: [
      'Cannot raise wrists above shoulder level',
      'Raises wrists to shoulder level but not above head',
      'Raises wrists above head but elbows not fully extended',
      'Raises arms fully straight above head',
    ],
  },
  floor_rise: {
    label: 'Floor rise (kneeling to standing)',
    maxGrade: 4,
    criteria: [
      'Unable to stand up from the floor',
      'Much difficulty, needs a chair or support',
      'Moderate difficulty, uses hands on thighs (Gowers-like)',
      'Mild difficulty, no use of hands',
      'Rises with no difficulty',
    ],
  },
  chair_rise: {
    label: 'Chair rise',
    maxGrade: 4,
    criteria: [
      'Unable to rise from the chair',
      'Much difficulty, pushes off chair with both hands',
      'Moderate difficulty, uses hands on thighs',
      'Mild difficulty, no hands but slow',
      'Rises with no difficulty',
    ],
  },
  stool_step: {
    label: 'Stool step',
    maxGrade: 3,
    criteria: [
      'Unable to step onto the stool',
      'Steps up only with support',
      'Steps up using hand on knee/thigh',
      'Steps up with no support',
    ],
  },
  pick_up_object: {
    label: 'Pick up object from floor',
    maxGrade: 2,
    criteria: [
      'Unable to bend and pick up the object',
      'Picks up object with difficulty, uses hands for support',
      'Picks up object with no difficulty',
    ],
  },
};

export const ACTION_IDS = Object.keys(CMAS_ACTIONS);

export function isValidAction(action) {
  return Object.prototype.hasOwnProperty.call(CMAS_ACTIONS, action);
}

export function isValidGrade(action, grade) {
  return isValidAction(action) && Number.isInteger(grade) && grade >= 0 && grade <= CMAS_ACTIONS[action].maxGrade;
}

export function gradesFor(action) {
  return Array.from({ length: CMAS_ACTIONS[action].maxGrade + 1 }, (_, i) => i);
}

// Joint vocabulary shared by pose estimation, animations and highlights.
export const JOINTS = [
  'head', 'l_shoulder', 'r_shoulder', 'l_elbow', 'r_elbow', 'l_wrist', 'r_wrist',
  'l_hip', 'r_hip', 'l_knee', 'r_knee', 'l_ankle', 'r_ankle',
];

export const BONES = [
  ['l_shoulder', 'r_shoulder'], ['l_hip', 'r_hip'],
  ['l_shoulder', 'l_hip'], ['r_shoulder', 'r_hip'],
  ['l_shoulder', 'l_elbow'], ['l_elbow', 'l_wrist'],
  ['r_shoulder', 'r_elbow'], ['r_elbow', 'r_wrist'],
  ['l_hip', 'l_knee'], ['l_knee', 'l_ankle'],
  ['r_hip', 'r_knee'], ['r_knee', 'r_ankle'],
];

// Kinematic feature names produced by the feature extraction model (model_1).
export const FEATURE_NAMES = [
  'range_of_motion', 'movement_completion', 'speed', 'smoothness',
  'symmetry', 'trunk_stability', 'no_compensation', 'independence',
];
