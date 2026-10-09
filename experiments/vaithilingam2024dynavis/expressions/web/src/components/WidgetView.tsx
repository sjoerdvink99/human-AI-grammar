// tool_5 compose: mounts sanitized widget_html_2 and turns user input into widget events.
import { useEffect, useRef } from "react";
import type { Cell, Widget, WidgetEvent } from "../../../shared/types";

function readValues(root: HTMLElement): Record<string, Cell | Cell[]> {
  const values: Record<string, any> = {};
  const els = root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input[name], select[name], textarea[name]");
  const checkboxCounts: Record<string, number> = {};
  els.forEach((el) => {
    if (el instanceof HTMLInputElement && el.type === "checkbox") checkboxCounts[el.name] = (checkboxCounts[el.name] ?? 0) + 1;
  });
  els.forEach((el) => {
    const name = el.name;
    if (el instanceof HTMLInputElement) {
      if (el.type === "checkbox") {
        if (checkboxCounts[name] > 1) {
          values[name] = values[name] ?? [];
          if (el.checked) values[name].push(el.value);
        } else values[name] = el.checked;
      } else if (el.type === "radio") {
        if (el.checked) values[name] = el.value;
        else if (!(name in values)) values[name] = null;
      } else if (el.type === "range" || el.type === "number") {
        values[name] = el.value === "" ? null : Number(el.value);
      } else values[name] = el.value;
    } else if (el instanceof HTMLSelectElement && el.multiple) {
      values[name] = Array.from(el.selectedOptions).map((o) => o.value);
    } else values[name] = el.value;
  });
  return values;
}

function showValues(root: HTMLElement, values: Record<string, unknown>) {
  root.querySelectorAll<HTMLElement>("[data-show]").forEach((el) => {
    const v = values[el.dataset.show!];
    el.textContent = Array.isArray(v) ? v.join(", ") : v === undefined || v === null ? "" : String(v);
  });
}

export function WidgetView({
  widget,
  onEvent,
  onRemove,
}: {
  widget: Widget;
  onEvent: (ev: WidgetEvent) => void;
  onRemove: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.innerHTML = widget.html;
    showValues(root, readValues(root));
    let frame = 0;
    const handler = (e: Event) => {
      const t = e.target as HTMLInputElement;
      if (e.type === "submit") e.preventDefault();
      const values = readValues(root) as Record<string, Cell>;
      if (t instanceof HTMLButtonElement && t.name) values[t.name] = t.value || true;
      showValues(root, values);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        onEventRef.current({ widgetId: widget.id, name: t?.name ?? "", value: (values[t?.name] ?? null) as Cell, values }),
      );
    };
    const click = (e: Event) => {
      if ((e.target as HTMLElement).closest("button")) handler(e);
    };
    root.addEventListener("input", handler);
    root.addEventListener("change", handler);
    root.addEventListener("click", click);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener("input", handler);
      root.removeEventListener("change", handler);
      root.removeEventListener("click", click);
    };
  }, [widget.id, widget.html]);

  return (
    <div className={`widget ${widget.error ? "widget-error" : ""}`}>
      <div className="widget-head">
        <strong>{widget.title}</strong>
        <span className="badge">{widget.kind === "edit" ? "from edit" : "requested"}</span>
        <button className="link" onClick={onRemove} title="Remove widget">×</button>
      </div>
      <div className="widget-prompt">“{widget.prompt}”</div>
      <div ref={ref} className="widget-body" />
      {widget.error && <div className="error small">{widget.error}</div>}
      <details className="code">
        <summary>callback</summary>
        <pre>{widget.callback}</pre>
      </details>
    </div>
  );
}
