import { DEFAULT_CONSTRAINTS, SPACE, appById, clone, yawFor } from './catalog.js';

const KEY = 'systemx.v1';

export const SAMPLE_LOGS = [
  { app: 'code', launches: 42, minutes: 1900, lastCell: 'center', context: 'software development' },
  { app: 'terminal', launches: 35, minutes: 600, lastCell: 'periphery', context: 'running builds and tests' },
  { app: 'browser', launches: 60, minutes: 1400, lastCell: 'center', context: 'research, documentation' },
  { app: 'chat', launches: 50, minutes: 300, lastCell: 'periphery', context: 'team communication' },
  { app: 'email', launches: 25, minutes: 240, lastCell: 'periphery', context: 'morning triage' },
  { app: 'docs', launches: 18, minutes: 700, lastCell: 'center', context: 'writing reports' },
  { app: 'music', launches: 12, minutes: 900, lastCell: 'periphery', context: 'background music while focusing' },
  { app: 'calendar', launches: 20, minutes: 60, lastCell: 'periphery', context: 'checking meetings' },
];

let nextId = 1;
export const uid = (p) => `${p}${Date.now().toString(36)}${(nextId++).toString(36)}`;

export function makeWindow(app, rect) {
  const a = appById(app);
  const w = rect?.w ?? Math.round(40 * Math.sqrt(a?.aspect ?? 1.3));
  const h = rect?.h ?? Math.round(w / (a?.aspect ?? 1.3));
  const win = { id: uid('w'), app, x: rect?.x ?? SPACE.eye.x - w / 2, y: rect?.y ?? SPACE.eye.y - h / 2, w, h, zoneId: null, cellId: null };
  win.yaw = yawFor(win);
  return win;
}

function initial() {
  return {
    mode: 'manual',
    tool: null, // {kind:'placeZone', zoneKind, templateId} | {kind:'drawOcclusion'}
    goal: '',
    selectedArrTemplates: ['columns2'],
    selectedRecTemplates: ['mainSide'],
    zones: [],
    windows: [
      makeWindow('browser', { x: 20, y: 30, w: 60, h: 42 }),
      makeWindow('notes', { x: 240, y: 40, w: 34, h: 42 }),
      makeWindow('music', { x: 250, y: 105, w: 34, h: 34 }),
    ],
    occlusion: [],
    logs: clone(SAMPLE_LOGS),
    constraints: clone(DEFAULT_CONSTRAINTS),
    pipeline: emptyPipeline(),
  };
}

export function emptyPipeline() {
  return {
    status: 'idle', // idle | running | review | error
    step: null,
    error: null,
    recommendedApps: [], relevanceScores: [], reasons: [],
    costMatrix: null, assignmentPrompt: '', assignments: null, rationale: '', issues: [],
    optimizedZones: null,
    suggested: [], // suggested_workspace versions: [v1, v2?]
    version: 0, // index into suggested shown/reviewed
    editing: false,
    decisions: {}, // app_decisions per window id: 'keep' | 'remove' | {swap: appId}
  };
}

export const state = load();

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.zones) {
      const base = initial();
      return { ...base, ...s, tool: null, pipeline: s.pipeline?.status === 'running' ? emptyPipeline() : { ...emptyPipeline(), ...s.pipeline } };
    }
  } catch {}
  return initial();
}

export function save() {
  const { tool, ...rest } = state;
  localStorage.setItem(KEY, JSON.stringify(rest));
}

export function resetAll() {
  localStorage.removeItem(KEY);
  Object.assign(state, initial());
}

/** Append to interaction_logs when the user launches or places an app. */
export function logUse(app, { launch = false, lastCell } = {}) {
  let l = state.logs.find((x) => x.app === app);
  if (!l) state.logs.push((l = { app, launches: 0, minutes: 0, lastCell: 'periphery', context: '' }));
  if (launch) l.launches += 1;
  if (lastCell) l.lastCell = lastCell;
}
