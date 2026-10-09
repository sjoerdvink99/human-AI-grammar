// cmas_action: instruction categorical — the fixed set of CMAS items.
// Grade ranges follow the CMAS scoring sheet as the implementer remembers it; edit here if needed.

export type JointName =
  | 'nose' | 'left_eye' | 'right_eye' | 'left_ear' | 'right_ear'
  | 'left_shoulder' | 'right_shoulder' | 'left_elbow' | 'right_elbow'
  | 'left_wrist' | 'right_wrist' | 'left_hip' | 'right_hip'
  | 'left_knee' | 'right_knee' | 'left_ankle' | 'right_ankle';

export const JOINTS: JointName[] = [
  'nose', 'left_eye', 'right_eye', 'left_ear', 'right_ear',
  'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow',
  'left_wrist', 'right_wrist', 'left_hip', 'right_hip',
  'left_knee', 'right_knee', 'left_ankle', 'right_ankle',
];

export const BONES: [JointName, JointName][] = [
  ['left_shoulder', 'right_shoulder'], ['left_shoulder', 'left_elbow'], ['left_elbow', 'left_wrist'],
  ['right_shoulder', 'right_elbow'], ['right_elbow', 'right_wrist'], ['left_shoulder', 'left_hip'],
  ['right_shoulder', 'right_hip'], ['left_hip', 'right_hip'], ['left_hip', 'left_knee'],
  ['left_knee', 'left_ankle'], ['right_hip', 'right_knee'], ['right_knee', 'right_ankle'],
  ['nose', 'left_eye'], ['nose', 'right_eye'], ['left_eye', 'left_ear'], ['right_eye', 'right_ear'],
];

export type MotionArchetype =
  | 'head_lift' | 'leg_touch' | 'leg_lift' | 'roll' | 'situp' | 'supine_sit'
  | 'arm_raise' | 'arm_hold' | 'floor_sit' | 'all_fours' | 'floor_rise' | 'chair_rise'
  | 'step' | 'pick_up';

export interface CmasAction {
  id: string;
  number: number;
  name: string;
  maxGrade: number;
  /** what each grade means, index = grade */
  gradeDescriptions: string[];
  archetype: MotionArchetype;
  /** joints that matter most for judging this item */
  keyJoints: JointName[];
}

const g = (...d: string[]) => d;

export const CMAS_ACTIONS: CmasAction[] = [
  { id: 'head_elevation', number: 1, name: 'Head elevation (neck flexion)', maxGrade: 4, archetype: 'head_lift',
    gradeDescriptions: g('Unable', '1–9 s', '10–29 s', '30–59 s', '≥ 60 s'),
    keyJoints: ['nose', 'left_shoulder', 'right_shoulder'] },
  { id: 'leg_raise', number: 2, name: 'Leg raise / touch object', maxGrade: 2, archetype: 'leg_touch',
    gradeDescriptions: g('Unable to lift leg off table', 'Clears table but cannot touch object', 'Lifts leg high enough to touch object'),
    keyJoints: ['right_hip', 'right_knee', 'right_ankle'] },
  { id: 'straight_leg_lift', number: 3, name: 'Straight leg lift / duration', maxGrade: 4, archetype: 'leg_lift',
    gradeDescriptions: g('Unable', '1–9 s', '10–29 s', '30–59 s', '≥ 60 s'),
    keyJoints: ['right_hip', 'right_knee', 'right_ankle'] },
  { id: 'supine_to_prone', number: 4, name: 'Supine to prone', maxGrade: 3, archetype: 'roll',
    gradeDescriptions: g('Unable to turn onto side', 'Turns onto side, cannot free arms', 'Turns with difficulty', 'Turns easily, arms freed'),
    keyJoints: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'] },
  { id: 'sit_ups', number: 5, name: 'Sit-ups', maxGrade: 6, archetype: 'situp',
    gradeDescriptions: g('None', '1 variant', '2 variants', '3 variants', '4 variants', '5 variants', 'All 6 variants'),
    keyJoints: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'] },
  { id: 'supine_to_sit', number: 6, name: 'Supine to sit', maxGrade: 3, archetype: 'supine_sit',
    gradeDescriptions: g('Unable', 'Much difficulty, very slow', 'Some difficulty', 'No difficulty'),
    keyJoints: ['left_shoulder', 'left_hip', 'left_elbow', 'left_wrist'] },
  { id: 'arm_raise_straighten', number: 7, name: 'Arm raise / straighten', maxGrade: 3, archetype: 'arm_raise',
    gradeDescriptions: g('Cannot raise wrists', 'Raises wrists to acromioclavicular joint', 'Raises wrists above head, elbows bent', 'Raises arms fully straight above head'),
    keyJoints: ['left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist'] },
  { id: 'arm_raise_duration', number: 8, name: 'Arm raise / duration', maxGrade: 4, archetype: 'arm_hold',
    gradeDescriptions: g('Unable', '1–9 s', '10–29 s', '30–59 s', '≥ 60 s'),
    keyJoints: ['left_shoulder', 'right_shoulder', 'left_wrist', 'right_wrist'] },
  { id: 'floor_sit', number: 9, name: 'Floor sit', maxGrade: 3, archetype: 'floor_sit',
    gradeDescriptions: g('Unable, afraid', 'Needs support', 'Some difficulty', 'No difficulty'),
    keyJoints: ['left_hip', 'right_hip', 'left_knee', 'right_knee'] },
  { id: 'all_fours', number: 10, name: 'All-fours manoeuvre', maxGrade: 4, archetype: 'all_fours',
    gradeDescriptions: g('Cannot go on all fours', 'Barely gets on all fours', 'Maintains, cannot crawl', 'Crawls forward', 'Extends leg while on all fours'),
    keyJoints: ['left_wrist', 'left_knee', 'left_hip', 'left_shoulder'] },
  { id: 'floor_rise', number: 11, name: 'Floor rise', maxGrade: 4, archetype: 'floor_rise',
    gradeDescriptions: g('Unable', 'Much difficulty', 'Moderate difficulty', 'Minimal difficulty', 'No difficulty'),
    keyJoints: ['left_hip', 'left_knee', 'left_ankle', 'left_wrist'] },
  { id: 'chair_rise', number: 12, name: 'Chair rise', maxGrade: 4, archetype: 'chair_rise',
    gradeDescriptions: g('Unable', 'Uses hands on knees/chair', 'Uses hands with some difficulty', 'No hands, some difficulty', 'No difficulty'),
    keyJoints: ['left_hip', 'left_knee', 'left_wrist', 'left_shoulder'] },
  { id: 'stool_step', number: 13, name: 'Stool step', maxGrade: 3, archetype: 'step',
    gradeDescriptions: g('Unable', 'Needs support from table/hand', 'Uses knee for support', 'No difficulty'),
    keyJoints: ['right_hip', 'right_knee', 'right_ankle'] },
  { id: 'pick_up', number: 14, name: 'Pick up object from floor', maxGrade: 2, archetype: 'pick_up',
    gradeDescriptions: g('Unable', 'Much difficulty, uses support', 'No difficulty'),
    keyJoints: ['left_hip', 'left_knee', 'left_wrist'] },
];

export const CMAS_ACTION_IDS = CMAS_ACTIONS.map((a) => a.id);

export function getAction(id: string): CmasAction {
  const a = CMAS_ACTIONS.find((x) => x.id === id);
  if (!a) throw new Error(`Unknown CMAS action: ${id}`);
  return a;
}

export function isValidGrade(actionId: string, grade: unknown): grade is number {
  const a = CMAS_ACTIONS.find((x) => x.id === actionId);
  return !!a && typeof grade === 'number' && Number.isInteger(grade) && grade >= 0 && grade <= a.maxGrade;
}
