// Installed widgets (widget_1, requested_widget_1, transform_widget_1) and their controls.
import { useEffect, useRef, useState } from 'react'
import type { InstalledWidget, WidgetEvent, WidgetTransformMapping } from '../types'
import { collectInputs } from '../tools/widgetTools'

interface CardProps {
  widget: InstalledWidget
  mapping: WidgetTransformMapping
  error?: string
  onEvent: (ev: WidgetEvent) => void
  onToggle: (widgetId: string, enabled: boolean) => void
}

function WidgetCard({ widget, mapping, error, onEvent, onToggle }: CardProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [showCode, setShowCode] = useState(false)
  const pending = useRef<number | null>(null)
  const onEventRef = useRef(onEvent)
  onEventRef.current = onEvent

  // Install the sanitized HTML once (re-rendering must not reset control state).
  useEffect(() => {
    const el = ref.current!
    el.innerHTML = widget.html
    const handler = () => {
      // [human specify] → widget_event (coalesced per animation frame while dragging)
      if (pending.current !== null) cancelAnimationFrame(pending.current)
      pending.current = requestAnimationFrame(() => {
        pending.current = null
        onEventRef.current({ widgetId: widget.id, inputs: collectInputs(el) })
      })
    }
    el.addEventListener('input', handler)
    el.addEventListener('change', handler)
    return () => {
      el.removeEventListener('input', handler)
      el.removeEventListener('change', handler)
    }
  }, [widget.html, widget.id])

  const m = mapping[widget.id]
  return (
    <div className="widget-card">
      <div className="widget-head">
        <span className="widget-title">{widget.title}</span>
        <span className={`badge ${widget.origin}`}>{widget.origin === 'edit' ? 'from edit' : 'requested'}</span>
      </div>
      <div className="widget-prompt">“{widget.prompt}”</div>
      <div className="widget-body" ref={ref} />
      {m && (
        <label className="switch-row" title="Enable or disable this widget's data transformations">
          <input type="checkbox" checked={m.enabled} onChange={(e) => onToggle(widget.id, e.target.checked)} />
          <span>Apply data transform{m.transforms.length === 1 ? '' : 's'} ({m.transforms.length})</span>
        </label>
      )}
      {error && <div className="error small">{error}</div>}
      <button className="link" onClick={() => setShowCode((s) => !s)}>{showCode ? 'hide' : 'show'} code</button>
      {showCode && (
        <div className="code-block">
          <div className="code-label">callback</div>
          <pre>{widget.callback}</pre>
          {m && (<><div className="code-label">active transforms</div><pre>{JSON.stringify(m.transforms, null, 1)}</pre></>)}
          {widget.warnings.length > 0 && <div className="muted small">tool_3 notes: {widget.warnings.join('; ')}</div>}
        </div>
      )}
    </div>
  )
}

export function WidgetPanel(props: { widgets: InstalledWidget[]; mapping: WidgetTransformMapping; errors: Record<string, string>; onEvent: CardProps['onEvent']; onToggle: CardProps['onToggle'] }) {
  if (!props.widgets.length) {
    return <div className="muted small">Widgets appear here after a natural-language edit, or when you request one.</div>
  }
  return (
    <div className="widget-list">
      {props.widgets.map((w) => (
        <WidgetCard key={w.id} widget={w} mapping={props.mapping} error={props.errors[w.id]} onEvent={props.onEvent} onToggle={props.onToggle} />
      ))}
    </div>
  )
}
