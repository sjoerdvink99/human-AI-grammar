// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import fs from 'node:fs';
import App from './App';
import TrimWindow from './TrimWindow';

const statePath = process.env.SX_STATE_FILE;

describe.skipIf(!statePath)('UI smoke test against a captured /api/state', () => {
  it('renders gallery, chat, timeline and trimming window', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const state = JSON.parse(fs.readFileSync(statePath!, 'utf8'));
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify(state))) as any;
    Element.prototype.scrollIntoView = () => {};
    const el = document.createElement('div');
    document.body.append(el);
    await act(async () => createRoot(el).render(<App />));
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    const text = el.textContent!;
    expect(text).toContain('Gallery');
    expect(text).toContain(state.videos[0].title);
    expect(text).toContain('Assistant');
    for (const m of state.agent.history) if (m.kind === 'result' && m.result.fn === 'overview') expect(text).toContain('Footage overview');
    for (const m of state.agent.history) if (m.kind === 'result' && m.result.fn === 'storyboard') expect(text).toContain('Storyboard');
    expect(el.querySelectorAll('.clip').length).toBe(state.timeline.clips.length);
    const el2 = document.createElement('div');
    await act(async () =>
      createRoot(el2).render(
        <TrimWindow state={state} videoId={state.timeline.clips[0].videoId} onClose={() => {}} setState={() => {}} onError={() => {}} />,
      ),
    );
    expect(el2.querySelectorAll('.frame').length).toBeGreaterThan(0);
  });
});
