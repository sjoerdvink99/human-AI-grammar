import { useState } from 'react';
import type { ObjectRegion, StepObjects, TutorialObject } from '../../../server/types.ts';
import type { Current } from '../../../server/current.ts';
import { api, fmt, newId, type ProjectView } from '../api';
import type { Edit } from './Editor';
import RegionEditor from './RegionEditor';

interface Props {
  project: ProjectView;
  cur: Current;
  edit: Edit;
  ready: boolean;
}

/** Process 4: [human modify] objects + step_objects, [human select] object_images_1, [human modify] object_regions. */
export default function ObjectsPanel({ project, cur, edit, ready }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [allFrames, setAllFrames] = useState<Record<string, boolean>>({});

  // objects_2 and step_objects_2 come from the same human edit, so both are written together.
  const setObjects = (objects: TutorialObject[], stepObjects: StepObjects[] = cur.stepObjects) =>
    edit({ objects_2: objects, step_objects_2: stepObjects });
  const update = (id: string, patch: Partial<TutorialObject>) => setObjects(cur.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  const remove = (id: string) => {
    if (!confirm('Delete this object?')) return;
    setObjects(
      cur.objects.filter((o) => o.id !== id),
      cur.stepObjects.map((so) => ({ ...so, objectIds: so.objectIds.filter((x) => x !== id) })),
    );
  };
  const add = () => {
    const id = newId('o', [...cur.objects.map((o) => o.id), ...(project.objects_1 ?? []).map((o) => o.id)]);
    setObjects([...cur.objects, { id, name: 'New object', note: '' }]);
    setOpen(id);
  };
  const toggleStep = (objectId: string, stepId: string) =>
    setObjects(
      cur.objects,
      cur.stepObjects.map((so) =>
        so.stepId !== stepId
          ? so
          : { ...so, objectIds: so.objectIds.includes(objectId) ? so.objectIds.filter((x) => x !== objectId) : [...so.objectIds, objectId] },
      ),
    );
  const setRegion = (r: ObjectRegion) =>
    edit({
      object_regions_2: [...cur.regions.filter((x) => !(x.objectId === r.objectId && x.frameId === r.frameId)), r],
    });

  if (!project.objects_1) {
    return (
      <>
        <h2>Objects</h2>
        <p className="muted placeholder">{project.processes.p2.status === 'error' ? 'Object extraction failed.' : 'Extracting objects…'}</p>
      </>
    );
  }

  return (
    <>
      <div className="panel-head">
        <h2>Objects</h2>
        <span className="muted">{project.objects_2 ? 'edited' : 'model draft'}</span>
        {project.objects_2 && ready && (
          <button
            className="small ghost"
            onClick={() => confirm('Discard your object edits and region adjustments?') && edit({ objects_2: null, step_objects_2: null, object_regions_2: null })}
          >
            Reset
          </button>
        )}
        <button className="small" disabled={!ready} onClick={add}>
          + Object
        </button>
      </div>
      <fieldset disabled={!ready} className="list">
        {cur.objects.map((o) => {
          const detected = (project.object_frames_1 ?? []).filter((f) => f.objectId === o.id).map((f) => f.frameId);
          const regionFrames = cur.regions.filter((r) => r.objectId === o.id).map((r) => r.frameId);
          const suggested = [...new Set([...detected, ...regionFrames])];
          const chosen = project.object_images_1[o.id] ?? suggested[0];
          const region = cur.regions.find((r) => r.objectId === o.id && r.frameId === chosen);
          const strip = allFrames[o.id] ? project.frames.map((f) => f.id) : suggested;
          const isOpen = open === o.id;
          const usedIn = cur.stepObjects.filter((so) => so.objectIds.includes(o.id)).map((so) => so.stepId);
          return (
            <article key={o.id} className={`obj-card ${isOpen ? 'open' : ''}`}>
              <div className="obj-row" onClick={() => setOpen(isOpen ? null : o.id)}>
                {chosen && region ? (
                  <Crop src={api.frameUrl(project.id, chosen)} box={region.box} aspect={(project.video_1?.width ?? 16) / (project.video_1?.height ?? 9)} />
                ) : chosen ? (
                  <img className="crop-thumb" src={api.frameUrl(project.id, chosen)} alt="" />
                ) : (
                  <div className="crop-thumb empty">{project.object_frames_1 ? '?' : '…'}</div>
                )}
                <div className="obj-text">
                  <b>{o.name}</b>
                  <small className="muted">{o.note || ' '}</small>
                  <small className="muted">
                    {usedIn.length ? `steps ${usedIn.map((id) => cur.steps.findIndex((s) => s.id === id) + 1).join(', ')}` : 'not used in any step'}
                    {!suggested.length && project.object_frames_1 ? ' · not found in video' : ''}
                  </small>
                </div>
                <span className="caret">{isOpen ? '▾' : '▸'}</span>
              </div>
              {isOpen && (
                <div className="obj-detail">
                  <div className="two">
                    <label>
                      Name
                      <input value={o.name} onChange={(e) => update(o.id, { name: e.target.value })} />
                    </label>
                    <label>
                      Note
                      <input value={o.note} onChange={(e) => update(o.id, { note: e.target.value })} />
                    </label>
                  </div>
                  <div className="step-toggles">
                    <span className="muted small-label">Used in steps</span>
                    {cur.steps.map((s, i) => (
                      <button
                        type="button"
                        key={s.id}
                        className={`toggle ${usedIn.includes(s.id) ? 'on' : ''}`}
                        title={s.title}
                        onClick={() => toggleStep(o.id, s.id)}
                      >
                        {i + 1}
                      </button>
                    ))}
                  </div>
                  <span className="muted small-label">
                    Image {allFrames[o.id] ? '(all frames)' : '(frames where the model found it)'}
                  </span>
                  <div className="strip">
                    {strip.map((fid) => (
                      <img
                        key={fid}
                        src={api.frameUrl(project.id, fid)}
                        className={fid === chosen ? 'chosen' : ''}
                        title={`t=${fmt(project.frames.find((f) => f.id === fid)?.t ?? 0)}`}
                        onClick={() => ready && edit({ object_images_1: { ...project.object_images_1, [o.id]: fid } })}
                        alt=""
                      />
                    ))}
                    <button type="button" className="small ghost" onClick={() => setAllFrames({ ...allFrames, [o.id]: !allFrames[o.id] })}>
                      {allFrames[o.id] ? 'Suggestions' : `All (${project.frames.length})`}
                    </button>
                  </div>
                  {chosen && (
                    <>
                      <span className="muted small-label">Drag to draw the region around the object</span>
                      <RegionEditor
                        src={api.frameUrl(project.id, chosen)}
                        box={region?.box ?? null}
                        disabled={!ready}
                        onChange={(box) => setRegion({ objectId: o.id, frameId: chosen, box })}
                      />
                    </>
                  )}
                  <button type="button" className="small danger" onClick={() => remove(o.id)}>
                    Delete object
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </fieldset>
    </>
  );
}

/** A cropped view of a frame, showing only the object's region. */
export function Crop({ src, box, aspect }: { src: string; box: [number, number, number, number]; aspect: number }) {
  const [x0, y0, x1, y1] = box;
  const w = x1 - x0;
  const h = y1 - y0;
  const ar = (w * aspect) / h;
  return (
    <div className="crop-thumb">
      <div className="crop-inner" style={{ aspectRatio: String(ar), [ar >= 1 ? 'width' : 'height']: '100%' }}>
        <img src={src} alt="" style={{ width: `${100 / w}%`, height: `${100 / h}%`, left: `${(-x0 / w) * 100}%`, top: `${(-y0 / h) * 100}%` }} />
      </div>
    </div>
  );
}
