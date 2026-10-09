// Process 4: (slide_templates_1: artifact spatial)* -> [human select] -> template_choice_1
import { SLIDE_TEMPLATES } from "../pipeline/templates";

const COLORS = { title: "#4a5bd4", text: "#999", bullets: "#7aa", image: "#e07a5f", code: "#555" };

export function TemplateGallery({ onChoose }: { onChoose: (templateId: string) => void }) {
  return (
    <div className="gallery">
      {SLIDE_TEMPLATES.map((t) => (
        <button key={t.id} className="tpl" onClick={() => onChoose(t.id)} title={`New slide: ${t.name}`}>
          <svg viewBox="0 0 160 90" width="100%">
            <rect width="160" height="90" fill="white" stroke="#ccc" />
            {t.regions.map((r, i) => (
              <rect key={i} x={r.x * 1.6} y={r.y * 0.9} width={r.w * 1.6} height={r.h * 0.9} rx={2}
                fill={COLORS[r.role]} opacity={r.role === "title" ? 0.8 : 0.3} />
            ))}
          </svg>
          <span>{t.name}</span>
        </button>
      ))}
    </div>
  );
}
