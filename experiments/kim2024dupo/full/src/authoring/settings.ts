// Process 1, [tool_1 execute]: chart_settings_1 + data_1 -> source_design_1
import type { ChartSettings, Dataset, Design, FieldType } from '../types';
import { anchorValue } from '../render/dataUtils';

const typeOf = (data: Dataset, field: string): FieldType =>
  data.columns.find((c) => c.name === field)?.type ?? 'nominal';

export function defaultSettings(data: Dataset): ChartSettings {
  const nominal = data.columns.find((c) => c.type !== 'quantitative');
  const quant = data.columns.find((c) => c.type === 'quantitative');
  const other = data.columns.find((c) => c.type === 'nominal' && c.name !== nominal?.name);
  const temporal = nominal?.type === 'temporal';
  return {
    chartType: temporal ? 'line' : 'bar',
    x: nominal?.name ?? data.columns[0].name,
    y: quant?.name ?? data.columns[1]?.name ?? data.columns[0].name,
    color: other?.name ?? null,
    aggregate: 'sum',
    title: data.name,
    width: 720,
    height: 420,
    legendOrient: 'right',
    annotations: [],
  };
}

export function settingsToDesign(settings: ChartSettings, data: Dataset): Design {
  const xType = typeOf(data, settings.x);
  const yType = typeOf(data, settings.y);
  const base: Design = {
    chartType: settings.chartType,
    x: { field: settings.x, type: xType === 'quantitative' && settings.chartType === 'bar' ? 'ordinal' : xType, title: settings.x },
    y: { field: settings.y, type: yType === 'quantitative' ? 'quantitative' : 'quantitative', title: settings.y },
    color: settings.color ? { field: settings.color, type: 'nominal', title: settings.color } : null,
    aggregate: settings.aggregate,
    transposed: false,
    width: settings.width,
    height: settings.height,
    mark: { size: null, strokeWidth: 2, points: settings.chartType === 'line', opacity: 1 },
    axisX: { visible: true, titleVisible: true, labelAngle: 0, labelLimit: 0, labelFontSize: 11, tickCount: null, grid: false },
    axisY: { visible: true, titleVisible: true, labelAngle: 0, labelLimit: 0, labelFontSize: 11, tickCount: null, grid: true },
    legend: { visible: !!settings.color, orient: settings.legendOrient },
    title: { text: settings.title, visible: !!settings.title, fontSize: 16, anchor: 'start' },
    subtitle: '',
    annotations: [],
    directLabels: false,
    tooltip: false,
    dataFilter: { topN: null },
  };
  base.annotations = settings.annotations
    .filter((a) => a.text.trim())
    .map((a, i) => ({
      id: `a${i + 1}`,
      text: a.text,
      x: a.x,
      y: anchorValue(base, data, a.x),
      dx: 40,
      dy: -10,
      connector: true,
      visible: true,
      fontSize: 12,
    }));
  return base;
}
