// tool_2: visualization specification preprocessing and validation module.
// Also tool_5 decompose for imported specs.
import * as vega from 'vega'
import { compile } from 'vega-lite'
import type { ChartContext, Row, Validation, VLSpec } from '../types'

const SCHEMA = 'https://vega.github.io/schema/vega-lite/v6.json'
const COMPOSITE = ['layer', 'hconcat', 'vconcat', 'concat', 'facet', 'repeat', 'spec']

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Preprocessing: drop embedded data (the host owns dataset_1), set schema and a default size. */
export function preprocessSpec(spec: VLSpec): VLSpec {
  const s: VLSpec = structuredClone(spec)
  delete s.data
  delete s.datasets
  s.$schema = SCHEMA
  if ('mark' in s && !('facet' in s) && !('repeat' in s)) {
    if (s.width === undefined) s.width = 520
    if (s.height === undefined) s.height = 320
  }
  return s
}

/** Attach the (possibly transformed) dataset rows to a spec for rendering. */
export function withData(spec: VLSpec, rows: Row[]): VLSpec {
  return { ...spec, data: { values: rows } }
}

function collectFields(node: unknown, used: Set<string>, derived: Set<string>, inEncoding = false) {
  if (Array.isArray(node)) {
    node.forEach((n) => collectFields(n, used, derived, inEncoding))
    return
  }
  if (!isObj(node)) return
  for (const [k, v] of Object.entries(node)) {
    if (k === 'as') {
      if (typeof v === 'string') derived.add(v)
      else if (Array.isArray(v)) v.forEach((x) => typeof x === 'string' && derived.add(x))
    }
    if (k === 'field' && typeof v === 'string' && inEncoding) used.add(v)
    collectFields(v, used, derived, inEncoding || k === 'encoding')
  }
}

/** [tool_2 evaluate]: JSON parsing, structure check, field check, Vega-Lite compilation and a headless Vega run. */
export async function evaluateSpec(specInput: string | VLSpec, rows: Row[]): Promise<Validation> {
  let raw: unknown
  if (typeof specInput === 'string') {
    try {
      raw = JSON.parse(specInput)
    } catch (e) {
      return { ok: false, stage: 'parse', error: `JSON parse error: ${(e as Error).message}` }
    }
  } else raw = specInput
  if (!isObj(raw)) return { ok: false, stage: 'structure', error: 'Specification must be a JSON object.' }
  if (!('mark' in raw) && !COMPOSITE.some((k) => k in raw)) {
    return { ok: false, stage: 'structure', error: 'Specification has no "mark" and no composition (layer/concat/facet/repeat).' }
  }
  const spec = preprocessSpec(raw)

  const known = new Set(rows.length ? Object.keys(rows[0]) : [])
  const used = new Set<string>()
  const derived = new Set<string>(['key', 'value'])
  collectFields(spec, used, derived)
  const hasPivot = JSON.stringify(spec).includes('"pivot"')
  const unknown = [...used].filter((f) => !known.has(f) && !derived.has(f) && !known.has(f.split('.')[0]) && !f.startsWith('repeat'))
  if (unknown.length && !hasPivot) {
    return { ok: false, stage: 'fields', error: `Unknown field(s): ${unknown.join(', ')}. Available fields: ${[...known].join(', ')}.` }
  }

  const warnings: string[] = []
  let compiled
  try {
    compiled = compile(withData(spec, rows.slice(0, 500)) as never, {
      logger: { level: () => 0, error: (...a: unknown[]) => { throw new Error(a.join(' ')) }, warn: (...a: unknown[]) => warnings.push(a.join(' ')), info: () => {}, debug: () => {} } as never,
    })
  } catch (e) {
    return { ok: false, stage: 'compile', error: `Vega-Lite compile error: ${(e as Error).message}` }
  }
  try {
    const view = new vega.View(vega.parse(compiled.spec), { renderer: 'none' })
    await view.runAsync()
    view.finalize()
  } catch (e) {
    return { ok: false, stage: 'runtime', error: `Vega runtime error: ${(e as Error).message}` }
  }
  return { ok: true, stage: 'ok', spec, error: warnings.length ? `warnings: ${warnings.join('; ')}` : undefined }
}

/** [tool_2 extract] (process 6): chart_validation → chart_error (language). */
export function extractChartError(v: Validation): string {
  return `[${v.stage}] ${v.error ?? 'unknown error'}`
}

function encodingsOf(enc: unknown): ChartContext['encodings'] {
  if (!isObj(enc)) return []
  return Object.entries(enc).map(([channel, d]) => {
    const def = isObj(d) ? d : {}
    return { channel, field: def.field, type: def.type, aggregate: def.aggregate, timeUnit: def.timeUnit, value: def.value }
  })
}

/** [tool_2 extract] (processes 4, 5): chart_spec → chart_context. */
export function extractChartContext(spec: VLSpec): ChartContext {
  const composition = COMPOSITE.find((k) => k in spec) ?? 'single'
  let encodings = encodingsOf(spec.encoding)
  let mark = spec.mark
  if (Array.isArray(spec.layer)) {
    mark = spec.layer.map((l) => (isObj(l) ? l.mark : undefined))
    encodings = encodings.concat(spec.layer.flatMap((l) => (isObj(l) ? encodingsOf(l.encoding) : [])))
  }
  return {
    composition,
    mark,
    encodings,
    transforms: Array.isArray(spec.transform) ? spec.transform : [],
    title: spec.title,
    width: spec.width,
    height: spec.height,
    params: spec.params,
  }
}

/** [tool_5 decompose] (process 3): imported_spec → dataset + chart_spec. */
export function decomposeImportedSpec(imported: unknown): { rows: Row[]; spec: VLSpec } {
  if (!isObj(imported)) throw new Error('Imported specification must be a JSON object.')
  let values: unknown
  const data = imported.data
  if (isObj(data) && Array.isArray(data.values)) values = data.values
  else if (isObj(data) && typeof data.name === 'string' && isObj(imported.datasets)) values = imported.datasets[data.name]
  if (!Array.isArray(values) || !values.length || !values.every(isObj)) {
    throw new Error('Imported specification must contain inline data (data.values with an array of objects).')
  }
  const spec = { ...imported }
  delete spec.data
  delete spec.datasets
  return { rows: values as Row[], spec: preprocessSpec(spec) }
}
