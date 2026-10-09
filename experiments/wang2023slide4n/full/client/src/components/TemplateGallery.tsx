import { SLIDE_TEMPLATES } from '../../../shared/templates';

// slide_templates_1 (artifact spatial)* — process 4 [human select] -> template_choice_1.
export default function TemplateGallery({ onPick, onClose }: { onPick: (templateId: string) => void; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <strong>Create a slide manually — choose a template</strong>
          <button className="small" onClick={onClose}>✕</button>
        </div>
        <div className="template-grid">
          {SLIDE_TEMPLATES.map((t) => (
            <button key={t.id} className="template" onClick={() => onPick(t.id)}>
              <div className="template-preview">
                {t.regions.map((r, i) => (
                  <div key={i} className={`region r-${r.role}`} style={{ left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` }}>
                    {r.role}
                  </div>
                ))}
              </div>
              <span>{t.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
