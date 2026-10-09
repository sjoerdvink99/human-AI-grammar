import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { delegate, executeCommand, getResult, listStates } from './scheduler.ts';
import { JOB_COMMANDS, type JobCommand } from '../shared/types.ts';

const app = express();
app.use(express.json({ limit: '20mb' }));

// tool_2 delegate (r4 + r5 → r6*); tool_3 execute starts automatically for queued jobs.
app.post('/api/delegate', (req, res) => {
  try {
    res.json({ jobs: delegate(req.body.spec, req.body.workflow) });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

app.get('/api/jobs', (_req, res) => res.json({ jobs: listStates() }));

// tool_2 execute (r15 + r16 → r17).
app.post('/api/command', (req, res) => {
  const { jobIds, command } = req.body as { jobIds: string[]; command: JobCommand };
  if (!Array.isArray(jobIds) || !JOB_COMMANDS.includes(command)) {
    res.status(400).json({ error: 'expected jobIds[] and a command in ' + JOB_COMMANDS.join('/') });
    return;
  }
  res.json({ states: executeCommand(jobIds, command) });
});

app.get('/api/results/:jobId', (req, res) => {
  const r = getResult(req.params.jobId);
  if (!r) res.status(404).json({ error: 'no result yet' });
  else res.json(r);
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  app.use(express.static(dist));
}

const port = Number(process.env.PORT ?? 3801);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
