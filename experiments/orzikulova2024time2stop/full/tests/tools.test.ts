import { describe, expect, it } from 'vitest';
import { FEATURE_NAMES } from '../shared/features.ts';
import type { ContextRecord, OveruseLabel, UsageSession } from '../shared/types.ts';
import { composeTrainingData, recencyFactor } from '../server/tools/compose.ts';
import { buildExplanations, featureImportances } from '../server/tools/explain.ts';
import { extractFeatures } from '../server/tools/features.ts';
import { generateOtherUsersData } from '../server/tools/otherUsers.ts';
import { buildAssignPrompt, validateAssignOutput, validateTrainOutput } from '../server/model/classifier.ts';
import { parseJsonObject } from '../server/model/provider.ts';

const t0 = new Date('2026-12-02T23:00:00').getTime(); // Wednesday, late night
const MIN = 60_000;

function ctx(over: Partial<ContextRecord> = {}): ContextRecord {
  return { simTime: t0, appId: 'instagram', sessionId: 's3', location: 'home', batteryLevel: 50, onWifi: true, trigger: 'periodic', ...over };
}

describe('tool_2 extract', () => {
  it('computes usage features from the session log', () => {
    const sessions = [
      { id: 's1', appId: 'instagram', start: t0 - 50 * MIN, end: t0 - 40 * MIN },
      { id: 's2', appId: 'mail', start: t0 - 30 * MIN, end: t0 - 25 * MIN },
      { id: 's3', appId: 'instagram', start: t0 - 15 * MIN, end: null },
    ] as UsageSession[];
    const f = extractFeatures(ctx(), sessions);
    expect(f.session_minutes).toBe(15);
    expect(f.app_minutes_today).toBe(25);
    expect(f.screen_minutes_today).toBe(30);
    expect(f.app_launches_last_hour).toBe(2);
    expect(f.phone_launches_last_hour).toBe(3);
    expect(f.minutes_since_last_use).toBe(25);
    expect(f.is_late_night).toBe(1);
    expect(f.is_work_hours).toBe(0);
    expect(f.at_home).toBe(1);
    expect(f.app_is_entertainment).toBe(1);
  });
});

describe('tool_2 compose', () => {
  it('weights own data more heavily and recent own data more than old', () => {
    const others = generateOtherUsersData(1, 2, 10);
    const feats = others[0].features;
    const labels: OveruseLabel[] = [
      { id: 'a', sessionId: null, appId: 'x', simTime: t0, features: feats, overuse: true, source: 'in_moment' },
      { id: 'b', sessionId: null, appId: 'x', simTime: t0 - 14 * 86_400_000, features: feats, overuse: false, source: 'feedback' },
    ];
    const td = composeTrainingData(others, labels, t0, 1);
    expect(td.ownCount).toBe(2);
    expect(td.otherCount).toBe(20);
    const own = td.rows.filter((r) => r.own);
    expect(own[0].weight).toBe(4);
    expect(own[1].weight).toBe(1); // two half-lives
    expect(td.rows.filter((r) => !r.own).every((r) => r.weight === 1)).toBe(true);
    expect(recencyFactor(t0 - 365 * 86_400_000, t0)).toBe(0.25);
  });
});

describe('tool_3 evaluate + translate', () => {
  it('attributes the logit and builds explanations from positive categories', () => {
    const others = generateOtherUsersData(3, 1, 30);
    const td = composeTrainingData(others, [], t0, 1);
    const weights = Object.fromEntries(FEATURE_NAMES.map((f) => [f, 0])) as Record<(typeof FEATURE_NAMES)[number], number>;
    weights.app_minutes_today = 1.5;
    weights.is_late_night = 1;
    weights.battery_level = -0.5;
    const model = { version: 1, trainedAt: t0, provider: 'local', intercept: 0, weights, means: td.means, stds: td.stds, threshold: 0.5, rationale: '', trainingSummary: { own: 0, others: 30, ownPositives: 0 } };
    const x = { ...others[0].features, app_minutes_today: 300, is_late_night: 1 };
    const imp = featureImportances(model, x);
    expect(imp.app_minutes_today).toBeGreaterThan(0);
    const ex = buildExplanations(imp, x, 'instagram');
    expect(ex[0].category).toBe('intensity');
    expect(ex[0].text).toContain('300 min on Instagram today');
    expect(ex[0].details.length).toBe(3);
    expect(ex.length).toBeLessThanOrEqual(3);
  });
});

describe('model output validation', () => {
  it('parses fenced JSON and validates training output', () => {
    const w = Object.fromEntries(FEATURE_NAMES.map((f) => [f, 0.1]));
    const parsed = parseJsonObject('Here:\n```json\n' + JSON.stringify({ intercept: -1, weights: { ...w, session_minutes: 9 }, threshold: 0.95 }) + '\n```');
    const out = validateTrainOutput(parsed);
    expect(out.weights.session_minutes).toBe(4);
    expect(out.threshold).toBe(0.8);
    expect(() => validateTrainOutput({ intercept: 0, weights: {} })).toThrow();
  });
  it('rejects inconsistent assign output', () => {
    expect(validateAssignOutput({ label: 'overuse', probability: 0.7 }, 0.5).label).toBe('overuse');
    expect(() => validateAssignOutput({ label: 'overuse', probability: 0.2 }, 0.5)).toThrow();
    expect(() => validateAssignOutput({ label: 'maybe', probability: 0.2 }, 0.5)).toThrow();
  });
  it('assign prompt contains only model + current features', () => {
    const td = composeTrainingData(generateOtherUsersData(1, 1, 5), [], t0, 1);
    const weights = Object.fromEntries(FEATURE_NAMES.map((f) => [f, 0.2])) as never;
    const prompt = buildAssignPrompt({ version: 1, trainedAt: 0, provider: 'x', intercept: 0, weights, means: td.means, stds: td.stds, threshold: 0.5, rationale: '', trainingSummary: { own: 0, others: 5, ownPositives: 0 } }, td.rows[0].features);
    for (const f of FEATURE_NAMES) expect(prompt).toContain(f);
  });
});
