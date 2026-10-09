// tool_5 execute: r11 / r15 handler + widget event (r22 / r23 / r25) + current spec -> new spec (r4_3 / r24 / r26) [+ transforms r27*]
import vm from 'node:vm';
import type { ChartSpec, Dataset, HandlerResult, Transform, WidgetEvent } from '../../shared/types.js';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export function runHandler(handler: string, spec: ChartSpec, event: WidgetEvent, data: Dataset): HandlerResult {
  const context = vm.createContext({
    __spec: clone(spec),
    __values: clone(event.values),
    __data: { columns: data.columns, rows: clone(data.rows.slice(0, 5000)) },
    __changed: event.widgetId,
    Math,
    JSON,
  });
  try {
    const out = vm.runInContext(
      `${handler}\n;JSON.stringify(handler(__spec, __values, __data, __changed) || { spec: __spec });`,
      context,
      { timeout: 1000 },
    ) as string;
    const res = JSON.parse(out) as { spec?: ChartSpec; transforms?: unknown };
    const newSpec = res.spec && typeof res.spec === 'object' ? res.spec : clone(spec);
    // transforms returned through the spec itself are lifted into the pipeline
    let transforms: Transform[] | undefined;
    if (Array.isArray(res.transforms)) transforms = res.transforms.filter((t) => t && typeof t === 'object') as Transform[];
    return { spec: newSpec, transforms };
  } catch (e) {
    return { spec: clone(spec), error: `Handler failed: ${(e as Error).message}` };
  }
}
