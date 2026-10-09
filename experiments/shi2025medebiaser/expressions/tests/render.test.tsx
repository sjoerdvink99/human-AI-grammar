// Smoke test: every view renders against a real workspace produced by the server walk-through.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { renderToString } from 'react-dom/server';
import { DatasetView } from '../web/src/components/DatasetView.tsx';
import { TrainView } from '../web/src/components/TrainView.tsx';
import { RoundView } from '../web/src/components/RoundView.tsx';
import type { Ctx } from '../web/src/App.tsx';

const file = 'data/workspace.json';
describe.skipIf(!fs.existsSync(file))('views render', () => {
  const ws = JSON.parse(fs.readFileSync(file, 'utf8'));
  const state = { ...ws, classifiers: ws.classifiers.map(({ weights: _w, ...c }: any) => c), provider: 'classifier' };
  for (const role of ['human_1', 'human_2'] as const) {
    const ctx: Ctx = { state, role, refresh: async () => {}, startJob: async () => null, setError: () => {}, busy: false };
    it(`renders all views as ${role}`, () => {
      expect(renderToString(<DatasetView ctx={ctx} onNext={() => {}} />)).toContain('Dataset');
      expect(renderToString(<TrainView ctx={ctx} onTrained={() => {}} />)).toContain('Training configuration');
      const html = renderToString(<RoundView ctx={ctx} onRetrainSetup={() => {}} />);
      expect(html).toContain('Rounds');
    });
  }
});
