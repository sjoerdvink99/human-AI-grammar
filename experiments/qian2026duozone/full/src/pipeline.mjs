// The two model roles in process 2: [model select] and [model assign].
import { callModel } from './model.mjs';
import { APP_CATALOG, APP_IDS } from '../public/js/catalog.js';
import { repairAssignments } from './tool3.mjs';

const RECOMMEND_SCHEMA = {
  type: 'object',
  properties: {
    apps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          app: { type: 'string', enum: APP_IDS },
          relevance: { type: 'number', minimum: 0, maximum: 1 },
          reason: { type: 'string' },
        },
        required: ['app', 'relevance'],
      },
    },
  },
  required: ['apps'],
};

const ASSIGN_SCHEMA = {
  type: 'object',
  properties: {
    assignments: {
      type: 'array',
      items: {
        type: 'object',
        properties: { cell: { type: 'string' }, app: { type: 'string' } },
        required: ['cell', 'app'],
      },
    },
    rationale: { type: 'string' },
  },
  required: ['assignments'],
};

/**
 * [model select]~  goal + recommendation_zones + interaction_logs + layout_constraints
 *   → recommended_apps* + relevance_scores*
 */
export async function recommendApps({ goal, zones, logs, constraints }) {
  if (!goal || !goal.trim()) throw new Error('A goal is required');
  const cellCount = zones.reduce((n, z) => n + z.cells.length, 0);
  if (!cellCount) throw new Error('Place at least one Recommendation Zone first');
  const maxApps = Math.min(APP_IDS.length, cellCount + 3);
  const prompt = [
    'You recommend applications for a user setting up an XR (mixed reality) workspace.',
    `USER GOAL: ${goal.trim()}`,
    '',
    'AVAILABLE APPLICATIONS (use only these ids):',
    ...APP_CATALOG.map((a) => `- ${a.id}: ${a.name}`),
    '',
    'PAST INTERACTION LOGS (app, launches, minutes used, where the window usually was, context):',
    ...(logs.length ? logs.map((l) => `- ${l.app}: ${l.launches} launches, ${l.minutes} min, ${l.lastCell}, "${l.context || ''}"`) : ['- none']),
    '',
    `RECOMMENDATION ZONES: ${zones.length} zone(s) with ${cellCount} cell(s) in total: ` +
      zones.map((z) => `${z.templateId} (${z.cells.length} cells, ${Math.round(z.w)}×${Math.round(z.h)} cm)`).join('; '),
    `LAYOUT CONSTRAINTS: ${JSON.stringify(constraints)}`,
    '',
    `Recommend between ${Math.min(cellCount, maxApps)} and ${maxApps} apps that help with the goal, ranked by`,
    'relevance (0 = irrelevant, 1 = essential). Use the logs to break ties toward apps the user habitually uses',
    'for similar work. Give a short reason for each.',
  ].join('\n');
  const raw = await callModel({ prompt, schema: RECOMMEND_SCHEMA });
  // Validation where the representation is produced: catalog-only, deduped, clamped, sorted.
  const seen = new Set();
  const items = (raw.apps || [])
    .filter((a) => APP_IDS.includes(a.app) && !seen.has(a.app) && seen.add(a.app))
    .map((a) => ({ app: a.app, relevance: Math.max(0, Math.min(1, Number(a.relevance) || 0)), reason: a.reason || '' }))
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, maxApps);
  if (!items.length) throw new Error('The model returned no valid apps');
  return {
    recommendedApps: items.map((i) => i.app),
    relevanceScores: items.map((i) => i.relevance),
    reasons: items.map((i) => i.reason),
  };
}

/**
 * [model assign]~  recommendation_zones + relevance_scores + assignment_prompt → app_assignments
 */
export async function assignApps({ assignmentPrompt, cells, apps, costMatrix }) {
  const raw = await callModel({ prompt: assignmentPrompt, schema: ASSIGN_SCHEMA });
  const { assignments, issues } = repairAssignments(raw, { cells, apps, costMatrix });
  return { assignments, rationale: raw.rationale || '', issues };
}
