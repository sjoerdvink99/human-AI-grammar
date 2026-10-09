// @vitest-environment jsdom
// Walks through all six processes in the UI with the model call stubbed (fetch is mocked).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App.tsx';
import { runPrograms } from '../server/execute.ts';

const VARIANTS = [
  'function slugify(title) {\n  const s = title.toLowerCase();\n  const parts = s.split(/[^a-z0-9]+/);\n  const kept = parts.filter(Boolean);\n  return kept.join("-");\n}',
  'function slugify(title) {\n  const s = title.toLowerCase().trim();\n  const t = s.replace(/[^a-z0-9]+/g, "-");\n  const u = t.replace(/^-|-$/g, "");\n  return u;\n}',
  'function slugify(title) {\n  let out = "";\n  for (const c of title.toLowerCase()) out += /[a-z0-9]/.test(c) ? c : "-";\n  const r = out.replace(/-+/g, "-");\n  return r;\n}',
  'function slugify(title) {\n  const n = title.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "");\n  const s = n.toLowerCase();\n  const parts = s.split(/[^a-z0-9]+/);\n  return parts.filter(Boolean).join("-");\n}',
];

let generateCalls = 0;
globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body));
  if (url === '/api/generate') {
    generateCalls++;
    expect(body.seed).toContain('slugify');
    return new Response(JSON.stringify({ variants: VARIANTS, dropped: 0 }), { status: 200 });
  }
  return new Response(JSON.stringify({ runs: runPrograms(body.programs, body.examples) }), { status: 200 });
}) as any;
globalThis.confirm = () => true;

afterEach(cleanup);

describe('System X walkthrough', () => {
  it('reaches every transformation', async () => {
    localStorage.clear();
    const { container } = render(<App />);

    // P1: specify r2, generate r3_1, normalize r3_2
    fireEvent.click(screen.getByText('Generate variants'));
    await screen.findByText('r1.1');
    expect(screen.getByText(/after normalization/)).toBeTruthy();

    // P2: map, pick via feature table, compare, run
    fireEvent.click(screen.getByText('2 · Explore & run'));
    expect(container.querySelectorAll('svg.scatter circle').length).toBe(4);
    fireEvent.click(screen.getByText(/feature table/));
    fireEvent.click(container.querySelectorAll('tbody tr')[0]);
    await screen.findByText(/Run 1 checked/);
    fireEvent.click(screen.getByText(/Run 1 checked/));
    await screen.findByText('Use as seed');
    expect(container.textContent).toContain('"hello-world"');

    // P3: assign groups, pick one, compare
    fireEvent.click(screen.getByText('3 · Group'));
    fireEvent.click(screen.getByText('Assign groups'));
    fireEvent.click(container.querySelector('.card.group')!);
    fireEvent.click(screen.getByText(/Compare 1 picked group/));
    expect(screen.getByText(/Group comparison/)).toBeTruthy();
    expect(container.querySelectorAll('svg.chart rect').length).toBeGreaterThan(0);

    // P4: compose, graph, pick node, run
    fireEvent.click(screen.getByText('4 · Recombine'));
    fireEvent.click(screen.getByText('Compose'));
    expect(screen.getByText(/crossover children/)).toBeTruthy();
    const node = [...container.querySelectorAll('g.node')].find((g) => !g.classList.contains('special'))!;
    fireEvent.click(node);
    await screen.findByText(/Programs containing the picked statements/);
    fireEvent.click(screen.getByText('check all'));
    fireEvent.click(screen.getByText(/^Run \d+ checked$/));
    await screen.findByText(/Runs of composed programs/);

    // P5: bulk edit -> r3_3
    fireEvent.click(screen.getByText('5 · Bulk edit'));
    fireEvent.change(screen.getByPlaceholderText(/toLowerCase\(\)/), { target: { value: 'toLowerCase' } });
    fireEvent.change(screen.getByPlaceholderText(/toLocaleLowerCase/), { target: { value: 'toLocaleLowerCase' } });
    fireEvent.click(screen.getByText(/Apply to 4 variants/));
    expect(screen.getByText(/r3_3 · edit/)).toBeTruthy();

    // P6: run -> seed r1_2 -> specify r2_2 -> generate r3_4
    fireEvent.click(screen.getByText('6 · Runs & reseed'));
    fireEvent.click(screen.getByText('Use as seed'));
    await screen.findByText(/Reseeded from run/);
    fireEvent.click(screen.getByText('Generate new round'));
    await waitFor(() => expect(generateCalls).toBe(2));
    await screen.findByText(/r3_4 · round 2/);
  });
});
