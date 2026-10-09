import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { draftText, labelInstruction, modifyText } from './prompts.js';

const app = express();
app.use(express.json({ limit: '1mb' }));

const str = (v: unknown, name: string, required = true): string => {
  if (typeof v !== 'string' || (required && !v.trim())) throw new HttpError(400, `"${name}" is required`);
  return v;
};
class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const route = (fn: (body: Record<string, unknown>) => Promise<unknown>) =>
  async (req: express.Request, res: express.Response) => {
    try {
      res.json(await fn(req.body ?? {}));
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 502;
      console.error(`[${req.path}]`, (e as Error).message);
      res.status(status).json({ error: (e as Error).message });
    }
  };

app.post('/api/draft', route(async (b) => ({
  text: await draftText({ prompt: str(b.prompt, 'prompt'), before: str(b.before ?? '', 'before', false), after: str(b.after ?? '', 'after', false) }),
})));

app.post('/api/modify', route(async (b) => ({
  text: await modifyText({
    text: str(b.text, 'text'),
    instruction: str(b.instruction, 'instruction'),
    before: str(b.before ?? '', 'before', false),
    after: str(b.after ?? '', 'after', false),
  }),
})));

app.post('/api/label', route(async (b) => ({
  label: await labelInstruction({ instruction: str(b.instruction, 'instruction') }),
})));

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
app.use(express.static(dist));
app.use((req, res) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/')) res.sendFile(path.join(dist, 'index.html'));
  else res.status(404).json({ error: 'Not found' });
});

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
