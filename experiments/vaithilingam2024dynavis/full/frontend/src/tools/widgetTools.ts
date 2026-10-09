// tool_3: widget synthesis and program analysis module, plus the tool_5 callback execution helpers.
import * as acorn from 'acorn'
import type { CallbackResult, DataSummary, VLSpec, WidgetRaw } from '../types'

const ALLOWED_TAGS = new Set(['DIV', 'SPAN', 'LABEL', 'INPUT', 'SELECT', 'OPTION', 'OPTGROUP', 'FIELDSET', 'LEGEND', 'P', 'SMALL', 'B', 'STRONG', 'I', 'EM', 'BR', 'DATALIST', 'OUTPUT'])
const ALLOWED_INPUT_TYPES = new Set(['range', 'number', 'text', 'checkbox', 'radio', 'date', 'color', 'month', 'search', ''])
const FORBIDDEN_GLOBALS = new Set(['document', 'window', 'fetch', 'XMLHttpRequest', 'eval', 'Function', 'importScripts', 'setTimeout', 'setInterval', 'localStorage', 'sessionStorage', 'globalThis', 'self', 'postMessage', 'WebSocket', 'indexedDB', 'navigator', 'location'])

export interface AnalyzedWidget { html: string; callback: string; keys: string[]; warnings: string[] }

function applyInitialValue(el: Element, value: unknown, group: Element[]) {
  if (el instanceof HTMLInputElement) {
    if (el.type === 'checkbox') {
      const on = group.length > 1 || Array.isArray(value)
        ? Array.isArray(value) && value.map(String).includes(el.value)
        : Boolean(value)
      if (on) el.setAttribute('checked', '')
      else el.removeAttribute('checked')
    } else if (el.type === 'radio') {
      if (String(value) === el.value) el.setAttribute('checked', '')
      else el.removeAttribute('checked')
    } else if (value !== undefined && value !== null) el.setAttribute('value', String(value))
  } else if (el instanceof HTMLSelectElement) {
    const vals = Array.isArray(value) ? value.map(String) : [String(value)]
    for (const o of Array.from(el.options)) {
      if (vals.includes(o.value || o.textContent || '')) o.setAttribute('selected', '')
      else o.removeAttribute('selected')
    }
  }
}

/** [tool_3 modify]: widget_html_1 + widget_callback_1 → widget_html_2 + widget_callback_2.
 *  Sanitizes and namespaces the HTML, initializes controls, and statically analyses the callback. */
export function analyzeWidget(raw: WidgetRaw, widgetId: string): AnalyzedWidget {
  const warnings: string[] = []

  // --- HTML ---
  const doc = new DOMParser().parseFromString(`<div id="root">${raw.html}</div>`, 'text/html')
  const root = doc.getElementById('root')!
  for (const el of Array.from(root.querySelectorAll('*'))) {
    if (!ALLOWED_TAGS.has(el.tagName)) {
      if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'IMG', 'SVG'].includes(el.tagName)) {
        warnings.push(`removed <${el.tagName.toLowerCase()}>`)
        el.remove()
      } else {
        el.replaceWith(...Array.from(el.childNodes)) // unwrap e.g. <form>, <h4>
      }
      continue
    }
    for (const attr of Array.from(el.attributes)) {
      const n = attr.name.toLowerCase()
      if (n.startsWith('on') || n === 'id' || n === 'style' || n === 'form' || n === 'for' || attr.value.trim().toLowerCase().startsWith('javascript:')) {
        el.removeAttribute(attr.name)
      }
    }
    if (el instanceof HTMLInputElement && !ALLOWED_INPUT_TYPES.has(el.getAttribute('type') ?? '')) {
      warnings.push(`unsupported input type "${el.type}" changed to text`)
      el.setAttribute('type', 'text')
    }
  }
  const controls = Array.from(root.querySelectorAll('input, select'))
  const unnamed = controls.filter((c) => !c.getAttribute('name'))
  if (unnamed.length) warnings.push(`${unnamed.length} control(s) without a name were removed`)
  unnamed.forEach((c) => c.remove())
  const named = controls.filter((c) => c.getAttribute('name'))
  if (!named.length) throw new Error('Widget has no named controls.')
  const keys = [...new Set(named.map((c) => c.getAttribute('name')!))]
  for (const key of keys) {
    const group = named.filter((c) => c.getAttribute('name') === key)
    for (const el of group) {
      el.setAttribute('data-key', key)
      el.setAttribute('name', `${widgetId}__${key}`) // namespace radio groups per widget
      if (key in raw.initial_inputs) applyInitialValue(el, raw.initial_inputs[key], group)
    }
  }
  const missing = Object.keys(raw.initial_inputs).filter((k) => !keys.includes(k))
  if (missing.length) warnings.push(`initial inputs without a control: ${missing.join(', ')}`)

  // --- callback program analysis ---
  let ast: acorn.Program
  try {
    ast = acorn.parse(raw.callback, { ecmaVersion: 'latest', sourceType: 'script' })
  } catch (e) {
    throw new Error(`Callback is not valid JavaScript: ${(e as Error).message}`)
  }
  let source = raw.callback
  const hasUpdateDecl = ast.body.some((n) => n.type === 'FunctionDeclaration' && n.id?.name === 'update')
  if (!hasUpdateDecl) {
    const only = ast.body.length === 1 ? ast.body[0] : null
    if (only?.type === 'ExpressionStatement' && (only.expression.type === 'ArrowFunctionExpression' || only.expression.type === 'FunctionExpression')) {
      source = `const update = (${raw.callback.trim().replace(/;$/, '')});`
      warnings.push('wrapped anonymous function as update()')
    } else {
      const fn = ast.body.find((n) => n.type === 'FunctionDeclaration')
      if (fn?.type !== 'FunctionDeclaration' || !fn.id) throw new Error('Callback must declare function update(spec, inputs, ctx).')
      source = `${raw.callback}\nconst update = ${fn.id.name};`
      warnings.push(`using ${fn.id.name}() as update()`)
    }
  }
  const forbidden = new Set<string>()
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(walk)
    const n = node as { type?: string; name?: string; property?: unknown; computed?: boolean; key?: unknown }
    if (n.type === 'Identifier' && n.name && FORBIDDEN_GLOBALS.has(n.name)) forbidden.add(n.name)
    for (const [k, v] of Object.entries(n)) {
      if (k === 'property' && !n.computed) continue // obj.document is fine
      if (k === 'key' && n.type === 'Property' && !n.computed) continue
      walk(v)
    }
  }
  walk(ast)
  if (forbidden.size) throw new Error(`Callback uses forbidden globals: ${[...forbidden].join(', ')}`)

  return { html: root.innerHTML, callback: source, keys, warnings }
}

/** widget_event: read the current values of a widget's controls. */
export function collectInputs(container: HTMLElement): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const els = Array.from(container.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-key]'))
  const keys = [...new Set(els.map((e) => e.dataset.key!))]
  for (const key of keys) {
    const group = els.filter((e) => e.dataset.key === key)
    const first = group[0]
    if (first instanceof HTMLSelectElement) {
      out[key] = first.multiple ? Array.from(first.selectedOptions).map((o) => o.value) : first.value
    } else if (first.type === 'checkbox') {
      out[key] = group.length > 1 ? group.filter((g) => (g as HTMLInputElement).checked).map((g) => g.value) : first.checked
    } else if (first.type === 'radio') {
      out[key] = (group.find((g) => (g as HTMLInputElement).checked) as HTMLInputElement | undefined)?.value ?? null
    } else if (first.type === 'range' || first.type === 'number') {
      out[key] = Number.isNaN(first.valueAsNumber) ? null : first.valueAsNumber
    } else out[key] = first.value
  }
  return out
}

export function callbackContext(summary: DataSummary | null) {
  return { fields: summary?.fields ?? [] }
}

/** [tool_5 execute]: run widget_callback_2 in a worker with a timeout → updated chart spec (+ data transforms). */
export function executeCallback(source: string, spec: VLSpec, inputs: Record<string, unknown>, ctx: unknown, timeoutMs = 3000): Promise<CallbackResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./callbackWorker.ts', import.meta.url), { type: 'module' })
    const timer = setTimeout(() => {
      worker.terminate()
      reject(new Error(`callback timed out after ${timeoutMs} ms`))
    }, timeoutMs)
    worker.onmessage = (e) => {
      clearTimeout(timer)
      worker.terminate()
      if (!e.data.ok) return reject(new Error(`callback error: ${e.data.error}`))
      const r = e.data.result
      if (!r || typeof r !== 'object' || typeof r.spec !== 'object' || r.spec === null || Array.isArray(r.spec)) {
        return reject(new Error('callback must return {spec, transforms?}'))
      }
      if (r.transforms !== undefined && (!Array.isArray(r.transforms) || !r.transforms.every((t: unknown) => t && typeof t === 'object'))) {
        return reject(new Error('callback "transforms" must be an array of transform objects'))
      }
      resolve(r as CallbackResult)
    }
    worker.onerror = (e) => {
      clearTimeout(timer)
      worker.terminate()
      reject(new Error(`callback error: ${e.message}`))
    }
    worker.postMessage({ source, spec, inputs, ctx })
  })
}
