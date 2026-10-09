import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dragEdit, generateImage, makeVariants, regionEdit } from './operations.ts';

const app = express();
app.use(express.json({ limit: '10mb' }));

function route(fn: (body: any) => Promise<unknown>, validate: (body: any) => string | null) {
  return async (req: express.Request, res: express.Response) => {
    const problem = validate(req.body);
    if (problem) return res.status(400).json({ error: problem });
    try {
      res.json(await fn(req.body));
    } catch (e) {
      console.error(e);
      res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
    }
  };
}

const hasSvg = (b: any) => typeof b?.image?.svg === 'string' && b.image.svg.includes('<svg');

// P1 model_1 generate
app.post(
  '/api/generate',
  route(generateImage, (b) =>
    typeof b?.finalPrompt === 'string' && b?.params && Array.isArray(b?.regions) ? null : 'finalPrompt, regions and params required',
  ),
);
// P1 model_2 modify -> variants
app.post(
  '/api/variants',
  route(makeVariants, (b) => (typeof b?.base?.svg === 'string' && b?.params ? null : 'base image and params required')),
);
// P2 model_2 modify (region)
app.post(
  '/api/region-edit',
  route(regionEdit, (b) =>
    !hasSvg(b) ? 'image required' : !b.region || b.region.w < 2 || b.region.h < 2 ? 'select a region first' : !b.instruction?.trim() ? 'instruction required' : null,
  ),
);
// P3 model_3 modify (drag)
app.post(
  '/api/drag-edit',
  route(dragEdit, (b) =>
    !hasSvg(b)
      ? 'image required'
      : !Array.isArray(b.handles) || !b.handles.length || b.handles.length !== b.targets?.length
        ? 'each handle point needs a target'
        : null,
  ),
);

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
