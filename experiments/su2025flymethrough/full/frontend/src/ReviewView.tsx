// Process 5 (Review mapped facilities): tool_4 composes map_view + facility_list;
// the user selects a facility; tool_4 focuses the view on its box.
import { useState } from "react";
import { MeshData, Project, typeColor } from "./api";
import MapView from "./MapView";

type Props = { project: Project; mesh: MeshData | null };

export default function ReviewView({ project, mesh }: Props) {
  const [selectedFacility, setSelectedFacility] = useState<string | null>(null);
  const m = project.metric_scale ?? 1;
  const facilityList = project.bounding_boxes.map((b) => ({
    id: b.id, type: b.object_type, description: b.description,
    size: b.size.map((s) => s * m), frames: b.frames_used.length,
  }));
  return (
    <div className="review">
      <section className="panel map-panel">
        <MapView mesh={mesh} poses={project.camera_poses} boxes={project.bounding_boxes} focusId={selectedFacility} height="calc(100vh - 170px)" />
      </section>
      <aside className="panel side">
        <h3>Facilities <span className="muted">({facilityList.length})</span></h3>
        {facilityList.length === 0 && <p className="muted">No facilities localized yet.</p>}
        <ul className="faclist">
          {facilityList.map((f) => (
            <li key={f.id} className={f.id === selectedFacility ? "on" : ""} onClick={() => setSelectedFacility(f.id)}>
              <span className="swatch" style={{ background: typeColor(f.type) }} />
              <div>
                <b>{f.type}</b>
                {f.description && <div className="muted small">{f.description}</div>}
                <div className="muted small">{f.size.map((s) => s.toFixed(2)).join(" × ")} m (≈) · seen in {f.frames} frames</div>
              </div>
            </li>
          ))}
        </ul>
        {selectedFacility && <button onClick={() => setSelectedFacility(null)}>Clear selection</button>}
        <p className="muted small">Drag to orbit, right-drag to pan, scroll to zoom. Sizes use the depth-derived metric scale.</p>
      </aside>
    </div>
  );
}
