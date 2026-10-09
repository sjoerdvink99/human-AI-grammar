import { ZONE_TEMPLATES } from "../../../shared/catalog";

/** [human select] on zone_templates_1 → selected_*_templates_1 (multi-select gallery). */
export function TemplateGallery({ selected, onChange }: { selected: string[]; onChange: (ids: string[]) => void }) {
  return (
    <div className="gallery">
      {ZONE_TEMPLATES.map((t) => {
        const on = selected.includes(t.id);
        return (
          <button
            key={t.id}
            className={`template ${on ? "on" : ""}`}
            onClick={() => onChange(on ? selected.filter((s) => s !== t.id) : [...selected, t.id])}
            title={t.name}
          >
            <div className="thumb">
              {t.zones.map((z, i) => (
                <div key={i} style={{ left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.w * 100}%`, height: `${z.h * 100}%` }} />
              ))}
            </div>
            <span>{t.name}</span>
            {on && <em className="order">{selected.indexOf(t.id) + 1}</em>}
          </button>
        );
      })}
    </div>
  );
}
