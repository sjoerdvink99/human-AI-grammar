/**
 * Operations on `(route_*: artifact graph)`.
 *
 * Pure functions, shared by the browser store and the server tools. Every function returns a new
 * tree so earlier versions of the route stay intact and can be compared or reverted.
 */
import type {
  AiRoute,
  Assessment,
  CandidatePlan,
  ManualRoute,
  Route,
  RouteNode,
} from './types.js';

let nodeCounter = 0;

export function nodeId(prefix = 'n'): string {
  nodeCounter += 1;
  return `${prefix}${nodeCounter}_${Math.random().toString(36).slice(2, 7)}`;
}

export function makeNode(partial: Partial<RouteNode> & { smiles: string }): RouteNode {
  return {
    id: partial.id ?? nodeId(),
    smiles: partial.smiles,
    canonicalSmiles: partial.canonicalSmiles ?? partial.smiles,
    origin: partial.origin ?? 'manual',
    reactionName: partial.reactionName,
    conditions: partial.conditions,
    aiRouteId: partial.aiRouteId,
    stepIndex: partial.stepIndex,
    assessment: partial.assessment,
    children: partial.children ?? [],
  };
}

/** `route_1` for a freshly submitted target: a single-node tree. */
export function initialRoute(assessment: Assessment): Route {
  return {
    version: 'route_1',
    revision: 1,
    root: makeNode({
      smiles: assessment.product_1.smiles,
      canonicalSmiles: assessment.product_1.canonicalSmiles,
      origin: 'target',
      assessment,
    }),
  };
}

export function cloneNode(node: RouteNode): RouteNode {
  return { ...node, children: node.children.map(cloneNode) };
}

export function cloneRoute(route: Route): Route {
  return { ...route, root: cloneNode(route.root) };
}

export function walk(node: RouteNode, visit: (n: RouteNode, depth: number, parent?: RouteNode) => void): void {
  const stack: { n: RouteNode; depth: number; parent?: RouteNode }[] = [{ n: node, depth: 0 }];
  while (stack.length) {
    const { n, depth, parent } = stack.pop()!;
    visit(n, depth, parent);
    for (const c of n.children) stack.push({ n: c, depth: depth + 1, parent: n });
  }
}

export function allNodes(route: Route): RouteNode[] {
  const out: RouteNode[] = [];
  walk(route.root, (n) => out.push(n));
  return out;
}

export function findNode(route: Route, id: string): RouteNode | undefined {
  return allNodes(route).find((n) => n.id === id);
}

export function depthOf(route: Route, id: string): number {
  let depth = -1;
  walk(route.root, (n, d) => {
    if (n.id === id) depth = d;
  });
  return depth;
}

/** Path from the root down to `id`, inclusive. */
export function pathTo(route: Route, id: string): RouteNode[] {
  const path: RouteNode[] = [];
  const search = (n: RouteNode, acc: RouteNode[]): boolean => {
    const next = [...acc, n];
    if (n.id === id) {
      path.push(...next);
      return true;
    }
    return n.children.some((c) => search(c, next));
  };
  search(route.root, []);
  return path;
}

export function leaves(node: RouteNode): RouteNode[] {
  const out: RouteNode[] = [];
  walk(node, (n) => {
    if (n.children.length === 0) out.push(n);
  });
  return out;
}

export function countNodes(node: RouteNode): number {
  let n = 0;
  walk(node, () => {
    n += 1;
  });
  return n;
}

export function stepCount(route: Route): number {
  let steps = 0;
  walk(route.root, (n) => {
    if (n.children.length > 0) steps += 1;
  });
  return steps;
}

/** Replace the subtree rooted at `id` with `replacement`, keeping the node's own identity. */
export function replaceSubtree(node: RouteNode, id: string, replacement: RouteNode): RouteNode {
  if (node.id === id) return replacement;
  return { ...node, children: node.children.map((c) => replaceSubtree(c, id, replacement)) };
}

/** Drop every child of `id`, turning it back into an open leaf. */
export function pruneChildren(node: RouteNode, id: string): RouteNode {
  if (node.id === id) {
    return { ...node, children: [], reactionName: undefined, conditions: undefined, aiRouteId: undefined };
  }
  return { ...node, children: node.children.map((c) => pruneChildren(c, id)) };
}

/**
 * `[human decompose]` of process 3 applied to the route: `manual_route_1` + `reactants_1*`
 * replace everything under the edited molecule.
 */
export function applyManualRoute(route: Route, manual: ManualRoute, version = 'route_2'): Route {
  const target = findNode(route, manual.targetNodeId);
  if (!target) return route;
  const replacement: RouteNode = {
    ...target,
    reactionName: manual.reactionName,
    conditions: manual.conditions,
    origin: target.origin === 'target' ? 'target' : 'manual',
    aiRouteId: undefined,
    children: manual.reactants_1.map((r) =>
      makeNode({
        smiles: r.smiles,
        canonicalSmiles: r.canonicalSmiles,
        origin: 'manual',
      }),
    ),
  };
  // The step itself is a manual one even when it deconstructs the target molecule.
  replacement.stepIndex = (target.stepIndex ?? 0) + 1;
  return {
    version,
    revision: route.revision + 1,
    root: replaceSubtree(route.root, manual.targetNodeId, replacement),
    note: `manual deconstruction of ${manual.productSmiles} (${manual.reactionName})`,
  };
}

/** Whether a node was produced by a manual deconstruction step. */
export function isManualStep(node: RouteNode): boolean {
  return node.children.length > 0 && node.children.every((c) => c.origin === 'manual');
}

/**
 * Graft a predicted route onto the tree under `targetNodeId`.
 * Used by `[tool_3 select]` (process 2) and `[human select]` (process 4); both replace whatever
 * currently sits under the molecule the AI was asked to continue from.
 */
export function graftAiRoute(
  route: Route,
  targetNodeId: string,
  aiRoute: AiRoute,
  version: string,
): Route {
  const target = findNode(route, targetNodeId);
  if (!target) return route;

  const byProduct = new Map<string, AiRoute['steps'][number]>();
  for (const step of aiRoute.steps) byProduct.set(step.canonicalProduct, step);

  const build = (smiles: string, canonical: string, depth: number): RouteNode => {
    const step = byProduct.get(canonical);
    if (!step || depth > 12) {
      return makeNode({ smiles, canonicalSmiles: canonical, origin: 'ai', aiRouteId: aiRoute.id });
    }
    byProduct.delete(canonical);
    return makeNode({
      smiles,
      canonicalSmiles: canonical,
      origin: 'ai',
      aiRouteId: aiRoute.id,
      reactionName: step.reactionName,
      conditions: step.conditions,
      stepIndex: depth + 1,
      children: step.reactants.map((r, i) =>
        build(r, step.canonicalReactants[i] ?? r, depth + 1),
      ),
    });
  };

  const grafted = build(target.smiles, target.canonicalSmiles, depthOf(route, targetNodeId));
  const replacement: RouteNode = {
    ...target,
    reactionName: grafted.reactionName,
    conditions: grafted.conditions,
    aiRouteId: aiRoute.id,
    children: grafted.children,
  };
  return {
    version,
    revision: route.revision + 1,
    root: replaceSubtree(route.root, targetNodeId, replacement),
    note: `AI route ${aiRoute.id} grafted onto ${target.smiles}`,
  };
}

/**
 * `[human modify]` of process 5: apply `chosen_revision_1` by reopening each step it names.
 * The result is a `route_2` again, which is how the design closes the loop.
 */
export function applyRevision(route: Route, plan: CandidatePlan): Route {
  let root = route.root;
  for (const step of plan.steps) root = pruneChildren(root, step.nodeId);
  return {
    version: 'route_2',
    revision: route.revision + 1,
    root,
    note: `revision ${plan.id} applied: reopened ${plan.steps.map((s) => s.smiles).join(', ')}`,
  };
}
