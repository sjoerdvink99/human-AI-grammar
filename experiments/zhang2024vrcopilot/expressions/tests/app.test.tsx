// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import App from '../src/App';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('App', () => {
  it('renders all three modes without crashing', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    await act(async () => createRoot(el).render(<App />));
    expect(el.textContent).toContain('Place by voice');
    expect(el.textContent).toContain('Catalog');
    const modeBtn = (label: string) => [...el.querySelectorAll('.modes button')].find((b) => b.textContent?.includes(label)) as HTMLElement;
    await act(async () => modeBtn('Automatic').click());
    expect(el.textContent).toContain('Furnish automatically');
    await act(async () => modeBtn('Wireframe').click());
    expect(el.textContent).toContain('Generate zones');
    expect(el.textContent).toContain('Convert zones → furniture');
    await act(async () => (el.querySelector('.ws-add') as HTMLElement).click());
    expect(el.querySelectorAll('.ws-tab').length).toBe(2);
  });
});
