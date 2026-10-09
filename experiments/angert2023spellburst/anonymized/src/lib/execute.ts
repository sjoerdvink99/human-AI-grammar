// `[tool_2 execute]`: run Vega-Lite code and render the chart (artifact visual) as SVG.
import * as vega from 'vega';
import { compile } from 'vega-lite';
import { parseSpec } from './spec';
import type { ChartSvg, Code } from './types';

const loader = vega.loader({ baseURL: '/' });

export async function execute(code: Code): Promise<ChartSvg> {
  const spec = parseSpec(code);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const compiled = compile(spec as any).spec;
  const view = new vega.View(vega.parse(compiled), { renderer: 'none', loader, logLevel: vega.None });
  try {
    await view.runAsync();
    return await view.toSVG();
  } finally {
    view.finalize();
  }
}

export function svgDataUri(svg: ChartSvg): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
