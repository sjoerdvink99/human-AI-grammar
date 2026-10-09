import express, { type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { z } from 'zod';
import { BriefSchema, ExpandSpecSchema, VariantSpecSchema } from '../shared/types.ts';
import * as ops from './ops.ts';

const app = express();
app.use(express.json({ limit: '1mb' }));

const TreeNodeSchema: z.ZodType<import('../shared/types.ts').TreeNode> = z.lazy(() =>
  z.object({
    id: z.string(),
    text: z.string().max(2000),
    kind: z.enum(['topic', 'branch', 'idea', 'detail', 'expansion', 'user', 'elaboration', 'variant']),
    children: z.array(TreeNodeSchema),
    fresh: z.boolean().optional(),
  }),
);
const SelectionSchema = z.object({
  treeIndex: z.number().int(),
  nodeId: z.string(),
  text: z.string(),
  path: z.array(z.string()),
});
const Branches = z.array(z.string().min(1)).min(1).max(8);

function route<S extends z.ZodTypeAny>(schema: S, handler: (body: z.infer<S>) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      return;
    }
    try {
      res.json(await handler(parsed.data));
    } catch (e) {
      console.error(e);
      res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
    }
  };
}

// Process 1
app.post('/api/p1/expand', route(z.object({ brief: BriefSchema }), (b) => ops.expandBrief(b.brief)));
app.post(
  '/api/p1/ideas',
  route(z.object({ brief: BriefSchema, branches: Branches, index: z.number().int().min(0) }), (b) =>
    ops.generateIdeas(b.brief, b.branches, b.index),
  ),
);
// Processes 1 and 4 (r5 → r6, r25 → r26)
app.post(
  '/api/p1/details',
  route(z.object({ brief: BriefSchema, branch: z.string().min(1), ideas: z.array(z.string()).min(1) }), (b) =>
    ops.generateDetails(b.brief, b.branch, b.ideas),
  ),
);
// Process 2
app.post(
  '/api/p2/expand-node',
  route(z.object({ brief: BriefSchema, tree: TreeNodeSchema, selection: SelectionSchema, spec: ExpandSpecSchema }), (b) =>
    ops.generateChildren(b.brief, b.tree, b.selection, b.spec),
  ),
);
// Process 3
app.post(
  '/api/p3/build-on',
  route(
    z.object({ brief: BriefSchema, tree: TreeNodeSchema, selection: SelectionSchema, userIdea: z.string().trim().min(1).max(500) }),
    (b) => ops.buildOnUserIdea(b.brief, b.tree, b.selection, b.userIdea),
  ),
);
// Process 4
app.post(
  '/api/p4/alt-ideas',
  route(z.object({ brief: BriefSchema, branches: Branches, index: z.number().int().min(0) }), (b) =>
    ops.generateIdeas(b.brief, b.branches, b.index, true),
  ),
);
// Process 5
app.post(
  '/api/p5/variants',
  route(z.object({ brief: BriefSchema, tree: TreeNodeSchema, selection: SelectionSchema, spec: VariantSpecSchema }), (b) =>
    ops.generateVariants(b.brief, b.tree, b.selection, b.spec),
  ),
);

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
