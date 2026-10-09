// tool_5 widget execution environment: runs a generated callback isolated from the page (no DOM access).
self.onmessage = (e: MessageEvent) => {
  const { source, spec, inputs, ctx } = e.data
  try {
    const update = new Function(`"use strict";\n${source}\nreturn update;`)()
    if (typeof update !== 'function') throw new Error('callback does not define update()')
    const result = update(structuredClone(spec), inputs, ctx)
    self.postMessage({ ok: true, result: JSON.parse(JSON.stringify(result ?? null)) })
  } catch (err) {
    self.postMessage({ ok: false, error: String((err as Error)?.message ?? err) })
  }
}
