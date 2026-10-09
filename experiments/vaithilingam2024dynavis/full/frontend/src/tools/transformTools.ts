// Widget-based data transformations (processes 10–12).
import * as vega from 'vega'
import { compile } from 'vega-lite'
import type { Row, VLTransform, WidgetTransformMapping } from '../types'

/** [tool_5 compose] (process 10) / [tool_5 modify] (process 11): record which transforms a widget owns. */
export function updateMapping(mapping: WidgetTransformMapping, widgetId: string, transforms: VLTransform[], order: number): WidgetTransformMapping {
  const prev = mapping[widgetId]
  return { ...mapping, [widgetId]: { transforms, enabled: prev?.enabled ?? true, order } }
}

/** [tool_5 select] (process 12): toggle a widget's transforms on/off. */
export function setEnabled(mapping: WidgetTransformMapping, widgetId: string, enabled: boolean): WidgetTransformMapping {
  const prev = mapping[widgetId]
  if (!prev) return mapping
  return { ...mapping, [widgetId]: { ...prev, enabled } }
}

/** [tool_5 compose] (process 11) / [tool_5 select] (process 12): ordered_transforms / enabled_transforms,
 *  enabled transforms in widget creation order. */
export function orderedEnabledTransforms(mapping: WidgetTransformMapping): VLTransform[] {
  return Object.values(mapping)
    .filter((m) => m.enabled)
    .sort((a, b) => a.order - b.order)
    .flatMap((m) => m.transforms)
}

/** [tool_4 execute]: apply Vega-Lite transforms to dataset_1 with the Vega dataflow → transformed_data. */
export async function applyTransforms(rows: Row[], transforms: VLTransform[]): Promise<Row[]> {
  if (!transforms.length) return rows
  const compiled = compile({ data: { values: rows }, transform: transforms, mark: 'point' } as never)
  const vgSpec = compiled.spec as { marks?: { from?: { data?: string } }[] }
  const name = vgSpec.marks?.[0]?.from?.data
  if (!name) throw new Error('could not locate transformed data')
  const view = new vega.View(vega.parse(compiled.spec), { renderer: 'none' })
  await view.runAsync()
  const out = view.data(name) as Row[]
  view.finalize()
  // Copy plain fields (drops Vega's internal tuple ids).
  return out.map((t) => ({ ...t }))
}
