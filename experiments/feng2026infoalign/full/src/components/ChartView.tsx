import type { ChartSpec, Palette } from '../../shared/types.ts';
import { chartSvg } from '../tools/chartSvg.ts';
import { DEFAULT_PALETTE } from '../../shared/validate.ts';
import { chartHeight } from '../tools/layoutOptimizer.ts';

/** charts (artifact visual): renders a chart spec as an inline SVG. */
export function ChartView({ chart, palette = DEFAULT_PALETTE, font = 'Inter', width = 300 }: { chart: ChartSpec; palette?: Palette; font?: string; width?: number }) {
  const h = chartHeight(chart);
  return (
    <figure className="chart-view">
      {chart.title && <figcaption>{chart.title}</figcaption>}
      <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} dangerouslySetInnerHTML={{ __html: chartSvg(chart, width, h, palette, font) }} />
    </figure>
  );
}
