import type { Student, TagOption, WardLayout } from './types.ts';

/** tag_options_1: predefined phases and actions of the deteriorating-patient scenario */
export const DEFAULT_TAG_OPTIONS: TagOption[] = [
  { id: 'ph_handover', label: 'Handover', kind: 'phase' },
  { id: 'ph_assessment', label: 'Patient assessment', kind: 'phase' },
  { id: 'ph_deterioration', label: 'Deterioration & escalation', kind: 'phase' },
  { id: 'ph_stabilisation', label: 'Stabilisation', kind: 'phase' },
  { id: 'ac_vitals', label: 'Vital signs taken', kind: 'action' },
  { id: 'ac_oxygen', label: 'Oxygen applied', kind: 'action' },
  { id: 'ac_call_help', label: 'Called for help', kind: 'action' },
  { id: 'ac_isbar', label: 'ISBAR to doctor', kind: 'action' },
  { id: 'ac_medication', label: 'Medication given', kind: 'action' },
  { id: 'ac_secondary_check', label: 'Secondary patient checked', kind: 'action' },
  { id: 'ac_missed', label: 'Missed / unsafe action', kind: 'action' },
];

export const DEFAULT_STUDENTS: Student[] = [
  { id: 'alex', name: 'Alex', role: 'Team leader', color: '#d9480f' },
  { id: 'bea', name: 'Bea', role: 'Nurse 2', color: '#1971c2' },
  { id: 'chris', name: 'Chris', role: 'Nurse 3', color: '#2f9e44' },
  { id: 'dana', name: 'Dana', role: 'Nurse 4', color: '#9c36b5' },
];

/** ward_layout_1: a two-bed simulated ward, in metres (origin bottom-left) */
export const DEFAULT_LAYOUT: WardLayout = {
  width: 12,
  height: 8,
  zones: [
    { id: 'bed1', label: 'Bed 1 — Mr Jones (primary)', task: 'primary', x: 0.4, y: 4.2, w: 3.6, h: 3.4 },
    { id: 'bed2', label: 'Bed 2 — Mrs Patel (secondary)', task: 'secondary', x: 8.0, y: 4.2, w: 3.6, h: 3.4 },
    { id: 'station', label: "Nurses' station", x: 4.6, y: 0.3, w: 2.8, h: 1.5 },
    { id: 'trolley', label: 'Medication trolley', x: 0.4, y: 0.3, w: 1.6, h: 1.2 },
    { id: 'door', label: 'Door', x: 10.4, y: 0.0, w: 1.4, h: 0.4 },
  ],
};
