// Process 12: transform_enabled toggles over widget_transform_mapping.
import type { MappedTransform, Widget } from "../../../shared/types";
import { describeTransform } from "../../../shared/transforms";

export function TransformsPanel({
  ordered,
  widgets,
  onToggle,
}: {
  ordered: { widgetId: string; index: number; item: MappedTransform }[];
  widgets: Widget[];
  onToggle: (widgetId: string, index: number, enabled: boolean) => void;
}) {
  if (ordered.length === 0) return <p className="muted small">Data transforms emitted by widgets appear here, in the order they are applied.</p>;
  return (
    <ol className="transforms">
      {ordered.map(({ widgetId, index, item }) => (
        <li key={`${widgetId}-${index}`} className={item.enabled ? "" : "disabled"}>
          <label>
            <input type="checkbox" checked={item.enabled} onChange={(e) => onToggle(widgetId, index, e.target.checked)} />
            <code>{describeTransform(item.transform)}</code>
          </label>
          <span className="muted small"> · {widgets.find((w) => w.id === widgetId)?.title ?? widgetId}</span>
        </li>
      ))}
    </ol>
  );
}
