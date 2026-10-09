import { describe, expect, it } from 'vitest';
import { makeHousingSample } from '../src/data/sample';
import { defaultViews, parseCsv } from '../src/data/load';
import { computeSelectionContext } from '../src/tools/selectionContext';
import { executeFunctionCalls, validateFunctionCalls } from '../src/tools/analysis';
import { validateSourceLocations, highlightRows } from '../src/tools/highlight';
import { extractPath } from '../src/tools/extractPath';
import { renderLatex } from '../src/tools/latexRender';
import { dataContext } from '../src/tools/dataSummary';
import type { FunctionCall, HistoryEntry, Selection } from '../src/types';

const data = makeHousingSample();
const views = defaultViews(data);
const sel: Selection = { id: 's1', viewId: 'view-1', kind: 'brush', ranges: { area_m2: [150, 400] }, categories: {}, mode: 'insights' };

describe('data', () => {
  it('sample is deterministic and has typed columns', () => {
    expect(makeHousingSample().rows[0]).toEqual(data.rows[0]);
    expect(data.columns.filter((c) => c.type === 'numeric')).toHaveLength(5);
  });
  it('default views reference existing columns', () => {
    expect(views.length).toBeGreaterThanOrEqual(3);
    for (const v of views) expect(data.columns.map((c) => c.name)).toContain(v.x);
  });
  it('parses CSV with type inference', () => {
    const d = parseCsv('a,b\n1,x\n2,y\n3,x', 'f.csv');
    expect(d.columns).toEqual([{ name: 'a', type: 'numeric' }, { name: 'b', type: 'categorical' }]);
    expect(d.rows[1]).toEqual({ a: 2, b: 'y' });
  });
  it('data context includes a row sample', () => {
    const c = dataContext(data, 50);
    expect(c.rowsCsv.split('\n').length).toBeLessThanOrEqual(52);
  });
});

describe('tool_1 selection context', () => {
  it('counts selected rows and compares with rest', () => {
    const c = computeSelectionContext(data, sel);
    expect(c.count).toBe(data.rows.filter((r) => (r.area_m2 as number) >= 150).length);
    const area = c.numeric.find((n) => n.field === 'area_m2')!;
    expect(area.selMean).toBeGreaterThan(area.restMean);
  });
});

describe('tool_2 analysis functions', () => {
  it('drops invalid calls', () => {
    const v = validateFunctionCalls([
      { name: 'compare_mean', args: { field: 'price_k' }, rationale: '' },
      { name: 'compare_mean', args: { field: 'neighborhood' }, rationale: '' },
      { name: 'nope', args: {}, rationale: '' },
      { name: 'correlation', args: { x: 'area_m2', y: 'price_k' }, rationale: '' },
      { name: 'compare_mean', args: { field: 'price_k' }, rationale: 'dup' },
    ], data);
    expect(v.map((c) => c.name)).toEqual(['compare_mean', 'correlation']);
  });
  it('executes every library function', () => {
    const calls: FunctionCall[] = ([
      { name: 'compare_mean', args: { field: 'price_k' } },
      { name: 'compare_spread', args: { field: 'price_k' } },
      { name: 'correlation', args: { x: 'area_m2', y: 'price_k' } },
      { name: 'category_lift', args: { field: 'type' } },
      { name: 'outliers', args: { field: 'price_k' } },
      { name: 'extremes', args: { field: 'year_built' } },
    ] as { name: string; args: Record<string, string> }[]).map((c) => ({ ...c, rationale: "" }));
    const out = executeFunctionCalls(data, sel, calls);
    expect(out).toHaveLength(6);
    for (const o of out) expect(o.statement).not.toMatch(/NaN|Unknown/);
    expect(out[3].values.topCategory).toBe('detached');
  });
});

describe('P4 source locations', () => {
  it('validates against views and highlights rows', () => {
    const locs = validateSourceLocations([
      { viewId: 'view-1', field: 'price_k', range: [900, 500], note: 'n' },
      { viewId: 'view-1', field: 'neighborhood', categories: ['Harbor'], note: 'not in view' },
      { viewId: 'view-9', field: 'price_k', range: [1, 2], note: 'bad view' },
      { viewId: 'view-2', field: 'neighborhood', categories: ['Harbor'], note: 'ok' },
    ], views, data.columns);
    expect(locs).toHaveLength(2);
    expect(locs[0].range).toEqual([500, 900]);
    const h = highlightRows(data, locs);
    expect(h.get('view-2')!.size).toBe(data.rows.filter((r) => r.neighborhood === 'Harbor').length);
  });
});

describe('P5 report tools', () => {
  const history: HistoryEntry[] = [
    { id: 'a', time: 1, kind: 'selection', summary: 'sel', details: { viewId: 'view-2' }, snapshots: [{ viewId: 'view-1', title: 'V1', svg: '<svg/>' }, { viewId: 'view-2', title: 'V2', svg: '<svg id="2"/>' }] },
    { id: 'b', time: 2, kind: 'qa', summary: 'qa', details: {}, snapshots: [] },
  ];
  it('extracts path in time order with screenshots', () => {
    const ex = extractPath(history, ['b', 'a']);
    expect(ex.selected_history.map((h) => h.id)).toEqual(['a', 'b']);
    expect(ex.screenshots).toHaveLength(1);
    expect(ex.screenshots[0].svg).toContain('id="2"');
    expect(ex.screenshots[0].figure).toBe('fig1');
  });
  it('renders the LaTeX subset', () => {
    const tex = String.raw`\documentclass{article}
\title{Prices \& Places}\author{Analyst}
\begin{document}
\maketitle
\begin{abstract}Short <b>abstract</b>.\end{abstract}
\section{Intro} Larger homes cost \textbf{more} (see Figure~\ref{fig:fig1}) at 3k/$m^2$. 50\% % comment
\begin{itemize}\item one \emph{a}\item two\end{itemize}
\begin{figure}[h]\centering\includegraphics[width=0.8\linewidth]{fig1}\caption{Price vs area}\label{fig:fig1}\end{figure}
\end{document}`;
    const html = renderLatex(tex, { fig1: 'data:x' });
    expect(html).toContain('<h1>Prices &amp; Places</h1>');
    expect(html).toContain('&lt;b&gt;abstract');
    expect(html).toContain('<h2>1 Intro</h2>');
    expect(html).toContain('<strong>more</strong>');
    expect(html).toContain('Figure&nbsp;1');
    expect(html).toContain('50%');
    expect(html).toContain('<i>m<sup>2</sup></i>');
    expect(html).not.toContain('comment');
    expect(html).toContain('<li>one <em>a</em></li>');
    expect(html).toContain('<img src="data:x"');
    expect(html).toContain('Price vs area');
  });
});
