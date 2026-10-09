// tool_5 [translate]: Design record -> Vega-Lite specification.
import type { TopLevelSpec } from 'vega-lite';
import type { Dataset, Design } from '../types';
import { filteredRows, seriesValues } from './dataUtils';

export function toVegaLite(d: Design, data: Dataset): TopLevelSpec {
  const rows = filteredRows(d, data);
  const cat = d.transposed ? 'y' : 'x';
  const meas = d.transposed ? 'x' : 'y';
  const aggregate = d.aggregate === 'none' ? undefined : d.aggregate;
  const isNominalBar = d.chartType === 'bar' && (d.x.type === 'nominal' || d.x.type === 'ordinal');

  const catEnc: any = {
    field: d.x.field,
    type: d.x.type,
    title: d.axisX.titleVisible ? d.x.title : null,
    axis: d.axisX.visible
      ? {
          labelAngle: d.transposed ? 0 : d.axisX.labelAngle,
          labelLimit: d.axisX.labelLimit || undefined,
          labelFontSize: d.axisX.labelFontSize,
          grid: d.axisX.grid,
          labelOverlap: true,
        }
      : null,
  };
  if (isNominalBar) catEnc.sort = `-${meas}`;
  const measEnc: any = {
    field: d.y.field,
    type: 'quantitative',
    aggregate,
    title: d.axisY.titleVisible ? d.y.title : null,
    axis: d.axisY.visible
      ? { labelFontSize: d.axisY.labelFontSize, grid: d.axisY.grid, tickCount: d.axisY.tickCount ?? undefined }
      : null,
  };
  const encoding: any = { [cat]: catEnc, [meas]: measEnc };
  if (d.color) {
    encoding.color = {
      field: d.color.field,
      type: 'nominal',
      title: d.color.title,
      legend: d.legend.visible ? { orient: d.legend.orient, labelFontSize: d.axisX.labelFontSize } : null,
    };
  }
  if (d.tooltip) {
    encoding.tooltip = [
      { field: d.x.field, type: d.x.type },
      { field: d.y.field, type: 'quantitative', aggregate },
      ...(d.color ? [{ field: d.color.field, type: 'nominal' }] : []),
    ];
  }

  const mark: any = { type: d.chartType, opacity: d.mark.opacity };
  if (d.mark.size) mark.size = d.mark.size;
  if (d.chartType === 'line') {
    mark.strokeWidth = d.mark.strokeWidth;
    mark.point = d.mark.points;
  }

  const layers: any[] = [{ mark, encoding }];

  // Direct labels: series end labels (colored lines) or value labels (single-series bars).
  if (d.directLabels) {
    if (d.color && d.chartType === 'line') {
      const values = seriesValues(d, { ...data, rows });
      const xs = [...values.keys()];
      const last = xs[xs.length - 1];
      const ends = [...(values.get(last)?.entries() ?? [])].map(([series, v]) => ({
        [d.x.field]: last,
        [d.y.field]: v,
        [d.color!.field]: series,
      }));
      layers.push({
        data: { values: ends },
        mark: { type: 'text', align: d.transposed ? 'center' : 'left', dx: d.transposed ? 0 : 5, dy: d.transposed ? -8 : 0, fontSize: d.axisX.labelFontSize },
        encoding: {
          [cat]: { field: d.x.field, type: d.x.type },
          [meas]: { field: d.y.field, type: 'quantitative' },
          text: { field: d.color.field },
          color: { field: d.color.field, type: 'nominal', legend: null },
        },
      });
    } else if (!d.color && d.chartType === 'bar') {
      layers.push({
        mark: {
          type: 'text',
          fontSize: Math.max(8, d.axisX.labelFontSize - 1),
          ...(d.transposed ? { align: 'left', dx: 3 } : { baseline: 'bottom', dy: -3 }),
        },
        encoding: {
          [cat]: { ...catEnc, axis: undefined, title: undefined },
          [meas]: { ...measEnc, axis: undefined, title: undefined },
          text: { field: d.y.field, type: 'quantitative', aggregate, format: '.3~s' },
        },
      });
    }
  }

  const title = d.title.visible || d.subtitle
    ? {
        text: d.title.visible ? d.title.text : '',
        subtitle: d.subtitle || undefined,
        fontSize: d.title.fontSize,
        anchor: d.title.anchor,
        subtitleFontSize: Math.max(9, d.title.fontSize - 5),
      }
    : undefined;

  return {
    $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
    width: d.width,
    height: d.height,
    autosize: { type: 'fit', contains: 'padding' },
    padding: 8,
    title,
    data: { values: rows },
    ...(layers.length === 1 ? { mark: layers[0].mark, encoding: layers[0].encoding } : { layer: layers }),
    config: { view: { stroke: null }, font: 'Inter, system-ui, sans-serif' },
  } as TopLevelSpec;
}
