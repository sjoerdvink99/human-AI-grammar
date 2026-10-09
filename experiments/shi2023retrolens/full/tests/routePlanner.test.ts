/**
 * Validation of `[model generate]~` output. These tests do not call a model: they feed recorded
 * model replies through the same validator the server uses, so the enforcement of
 * `route_constraints_1` is tested without spending a model call.
 */
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_ROUTE_CONSTRAINTS, type RouteConstraints } from '../shared/types';
import { initialRoute } from '../shared/route';
import { assessMolecule } from '../server/tools/allocation';
import { extractJson } from '../server/provider';

vi.mock('../server/provider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../server/provider')>();
  return {
    ...actual,
    callModel: vi.fn(async () => ({ text: (globalThis as any).__reply as string, model: 'test' })),
  };
});

const { generateAiRoutes } = await import('../server/model/routePlanner');

const TARGET = 'O=C(Cc1ccccc1)NC1CCCCC1';

async function run(reply: unknown, constraints: Partial<RouteConstraints> = {}) {
  (globalThis as any).__reply = typeof reply === 'string' ? reply : JSON.stringify(reply);
  const assessment = await assessMolecule(TARGET);
  const route = initialRoute(assessment);
  return generateAiRoutes({
    assessment,
    route,
    targetNodeId: route.root.id,
    constraints: { ...DEFAULT_ROUTE_CONSTRAINTS, ...constraints },
  });
}

const goodRoute = {
  confidence: 0.82,
  rationale: 'disconnect the amide',
  steps: [
    {
      product: TARGET,
      reaction_name: 'amide coupling',
      reactants: ['OC(=O)Cc1ccccc1', 'NC1CCCCC1'],
      conditions: 'EDC, DMAP',
    },
  ],
};

describe('extractJson', () => {
  it('reads JSON out of a fenced reply', () => {
    expect(extractJson('sure:\n```json\n{"a":1}\n```\n')).toEqual({ a: 1 });
  });

  it('reads JSON with braces inside strings', () => {
    expect(extractJson('{"a":"}{"}')).toEqual({ a: '}{' });
  });

  it('throws on a reply with no JSON', () => {
    expect(() => extractJson('I cannot help with that.')).toThrow();
  });
});

describe('validation of ai_routes_1', () => {
  it('accepts a well-formed route and reports its confidence', async () => {
    const result = await run({ routes: [goodRoute] });
    expect(result.ai_routes_1).toHaveLength(1);
    expect(result.route_confidences_1).toEqual([0.82]);
    // Both leaves of this route are catalog building blocks.
    expect(result.ai_routes_1[0].availableLeaves).toHaveLength(2);
    expect(result.ai_routes_1[0].unavailableLeaves).toHaveLength(0);
  });

  it('rejects a route whose first step is not the target', async () => {
    const result = await run({
      routes: [{ ...goodRoute, steps: [{ ...goodRoute.steps[0], product: 'c1ccccc1' }] }],
    });
    expect(result.ai_routes_1).toHaveLength(0);
    expect(result.rejected[0].reason).toMatch(/target/);
  });

  it('rejects invalid SMILES', async () => {
    const result = await run({
      routes: [{ ...goodRoute, steps: [{ ...goodRoute.steps[0], reactants: ['Q%%%'] }] }],
    });
    expect(result.rejected[0].reason).toMatch(/not a valid SMILES/);
  });

  it('enforces maxSteps', async () => {
    const result = await run(
      {
        routes: [
          {
            ...goodRoute,
            steps: [
              goodRoute.steps[0],
              { product: 'OC(=O)Cc1ccccc1', reaction_name: 'SN2 alkylation', reactants: ['BrCc1ccccc1'] },
            ],
          },
        ],
      },
      { maxSteps: 1 },
    );
    expect(result.rejected[0].reason).toMatch(/over the limit of 1/);
  });

  it('enforces maxReactantsPerStep', async () => {
    const result = await run({ routes: [goodRoute] }, { maxReactantsPerStep: 1 });
    expect(result.rejected[0].reason).toMatch(/reactants, over the limit/);
  });

  it('enforces avoided reaction classes', async () => {
    const result = await run({ routes: [goodRoute] }, { avoidReactionClasses: ['amide coupling'] });
    expect(result.rejected[0].reason).toMatch(/avoided reaction class/);
  });

  it('enforces purchasable leaves', async () => {
    const exotic = {
      ...goodRoute,
      steps: [
        {
          ...goodRoute.steps[0],
          reactants: ['OC(=O)Cc1ccc(C2CCC2C#N)cc1', 'NC1CCCCC1'],
        },
      ],
    };
    const accepted = await run({ routes: [exotic] });
    expect(accepted.ai_routes_1[0].unavailableLeaves).toHaveLength(1);

    const result = await run({ routes: [exotic] }, { requirePurchasableLeaves: true });
    expect(result.ai_routes_1).toHaveLength(0);
    expect(result.rejected[0].reason).toMatch(/not in the purchasable catalog/);
  });

  it('rejects a step that deconstructs a molecule no earlier step produced', async () => {
    const result = await run({
      routes: [
        {
          ...goodRoute,
          steps: [
            goodRoute.steps[0],
            { product: 'Clc1ccccc1', reaction_name: 'SN2 alkylation', reactants: ['Brc1ccccc1'] },
          ],
        },
      ],
    });
    expect(result.rejected[0].reason).toMatch(/neither the target nor a reactant/);
  });

  it('drops duplicate routes', async () => {
    const result = await run({ routes: [goodRoute, { ...goodRoute, confidence: 0.4 }] });
    expect(result.ai_routes_1).toHaveLength(1);
    expect(result.rejected[0].reason).toMatch(/duplicate/);
  });

  it('clamps an out-of-range confidence', async () => {
    const result = await run({ routes: [{ ...goodRoute, confidence: 12 }] });
    expect(result.route_confidences_1).toEqual([1]);
  });

  it('accepts a fenced reply with prose around it', async () => {
    const result = await run(`Here you go:\n\`\`\`json\n${JSON.stringify({ routes: [goodRoute] })}\n\`\`\``);
    expect(result.ai_routes_1).toHaveLength(1);
  });

  it('refuses to run for a molecule allocated to the chemist', async () => {
    (globalThis as any).__reply = JSON.stringify({ routes: [goodRoute] });
    const assessment = await assessMolecule('O=C1NCCCCCCCCCCCCCCNC(=O)c2ccccc21');
    const route = initialRoute(assessment);
    await expect(
      generateAiRoutes({
        assessment,
        route,
        targetNodeId: route.root.id,
        constraints: DEFAULT_ROUTE_CONSTRAINTS,
      }),
    ).rejects.toThrow(/not allocated to the AI planner/);
  });
});
