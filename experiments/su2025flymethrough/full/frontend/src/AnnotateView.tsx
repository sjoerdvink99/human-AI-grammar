// Process 2 (Annotate indoor facilities) and process 3 (Refine segmentation masks),
// plus the confirmation step that starts process 4.
import { useEffect, useMemo, useState } from "react";
import { Annotation, api, frameUrl, Point, Project, typeColor } from "./api";
import FrameCanvas, { Overlay } from "./FrameCanvas";

type Props = { project: Project; presets: string[]; onChange: (p?: Project) => void; aspect: number };

export default function AnnotateView({ project, presets, onChange, aspect }: Props) {
  const pid = project.id;
  const sel = project.selected_frames;
  const [active, setActive] = useState<number | null>(sel[0] ?? null);
  // P2 draft
  const [objectType, setObjectType] = useState("");
  const [custom, setCustom] = useState("");
  const [description, setDescription] = useState("");
  const [draftPoints, setDraftPoints] = useState<Point[]>([]);
  // P3 refine
  const [refineId, setRefineId] = useState<string | null>(null);
  const [refinePoints, setRefinePoints] = useState<Point[]>([]);
  const [previewRound, setPreviewRound] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (active === null || !sel.includes(active)) setActive(sel[0] ?? null);
  }, [sel, active]);

  const refining = project.annotations.find((a) => a.id === refineId) ?? null;
  useEffect(() => {
    if (refining) {
      setActive(refining.frame);
      setRefinePoints(refining.points_history[refining.points_history.length - 1]);
      setPreviewRound(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refineId]);

  const toggleFrame = async (i: number) => {
    const next = sel.includes(i) ? sel.filter((f) => f !== i) : [...sel, i];
    onChange(await api.setSelected(pid, next));
    if (!sel.includes(i)) setActive(i);
  };

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const effectiveType = (objectType === "__custom" ? custom : objectType).trim();
  const segment = () =>
    run(async () => {
      await api.annotate(pid, { frame: active!, object_type: effectiveType, description, points: draftPoints });
      setDraftPoints([]);
      setDescription("");
    });
  const refine = () => run(() => api.refine(pid, refining!.id, refinePoints));

  const onFrame = project.annotations.filter((a) => a.frame === active);
  const overlays: Overlay[] = onFrame
    .filter((a) => !refining || a.id !== refining.id)
    .map((a) => ({ poly: a.mask, color: typeColor(a.object_type), label: a.object_type }));
  if (refining) {
    overlays.push({ poly: refining.mask, color: typeColor(refining.object_type), label: refining.object_type, strong: true });
    if (previewRound !== null) overlays.push({ poly: refining.masks_history[previewRound], color: "#ffffff", dashed: true });
  }

  const frame = active !== null ? project.video_frames[active] : null;
  const byFrame = useMemo(() => {
    const m = new Map<number, number>();
    project.annotations.forEach((a) => m.set(a.frame, (m.get(a.frame) ?? 0) + 1));
    return m;
  }, [project.annotations]);

  return (
    <div className="annotate">
      <section className="panel">
        <h3>1 · Choose frames to annotate <span className="muted">({sel.length} selected of {project.video_frames.length}; click a thumbnail to toggle)</span></h3>
        <div className="filmstrip">
          {project.video_frames.map((f) => (
            <button key={f.index} className={`thumb ${sel.includes(f.index) ? "on" : ""} ${active === f.index ? "active" : ""}`}
              onClick={() => toggleFrame(f.index)} title={`frame ${f.index} · ${f.time}s`}>
              <img src={frameUrl(pid, f)} loading="lazy" alt="" />
              <span className="thumb-idx">{f.index}</span>
              {byFrame.get(f.index) ? <span className="thumb-badge">{byFrame.get(f.index)}</span> : null}
            </button>
          ))}
        </div>
        {sel.length > 0 && (
          <div className="pills">
            Selected:
            {sel.map((i) => (
              <button key={i} className={`pill ${i === active ? "on" : ""}`} onClick={() => { setActive(i); setRefineId(null); }}>
                frame {i}
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="annotate-main">
        <section className="panel canvas-panel">
          {frame ? (
            <>
              <FrameCanvas
                src={frameUrl(pid, frame)}
                aspect={aspect}
                overlays={overlays}
                points={refining ? refinePoints : draftPoints}
                onPointsChange={refining ? setRefinePoints : effectiveType ? setDraftPoints : undefined}
                disabled={busy}
              />
              <p className="hint">
                {refining
                  ? "Refining: click to add a positive point, shift+click or right-click for a negative point, click a point to remove it."
                  : effectiveType
                    ? `Click the ${effectiveType}: click = positive, shift+click / right-click = negative, click a point to remove it.`
                    : "Pick a facility type on the right before clicking the object."}
              </p>
            </>
          ) : (
            <div className="empty">Select at least one frame above.</div>
          )}
        </section>

        <aside className="panel side">
          {!refining ? (
            <>
              <h3>2 · Facility type</h3>
              <div className="chips">
                {presets.map((t) => (
                  <button key={t} className={`chip ${objectType === t ? "on" : ""}`} style={{ borderColor: typeColor(t) }}
                    onClick={() => setObjectType(t)}>{t}</button>
                ))}
                <button className={`chip ${objectType === "__custom" ? "on" : ""}`} onClick={() => setObjectType("__custom")}>custom…</button>
              </div>
              {objectType === "__custom" && (
                <input className="text" placeholder="custom facility type" value={custom} onChange={(e) => setCustom(e.target.value)} />
              )}
              <textarea className="text" rows={2} placeholder="optional description (e.g. 'next to the lift, 2nd floor')"
                value={description} onChange={(e) => setDescription(e.target.value)} />
              <h3>3 · Click the object</h3>
              <p className="muted">{draftPoints.filter((p) => p.positive).length} positive · {draftPoints.filter((p) => !p.positive).length} negative clicks</p>
              <div className="row">
                <button className="primary" disabled={busy || !frame || !effectiveType || !draftPoints.some((p) => p.positive)} onClick={segment}>
                  {busy ? "Segmenting…" : "Segment object"}
                </button>
                <button disabled={busy || draftPoints.length === 0} onClick={() => setDraftPoints([])}>Clear clicks</button>
              </div>
            </>
          ) : (
            <RefinePanel a={refining} points={refinePoints} busy={busy} onRefine={refine}
              previewRound={previewRound} setPreviewRound={setPreviewRound}
              onRevert={(k) => run(() => api.patch(pid, refining.id, { revert_to: k }).then((a) => setRefinePoints(a.points_history[a.points_history.length - 1])))}
              onDone={() => setRefineId(null)} />
          )}
          {busy && <div className="loading"><span className="spinner" /> model_1 is segmenting…</div>}
          {error && <div className="error">{error}</div>}

          <h3>Annotations <span className="muted">({project.annotations.length})</span></h3>
          <ul className="annlist">
            {project.annotations.map((a) => (
              <AnnotationRow key={a.id} a={a} pid={pid} active={a.id === refineId} busy={busy}
                onOpen={() => { setActive(a.frame); setRefineId(null); }}
                onRefine={() => setRefineId(a.id)}
                onChanged={() => onChange()} />
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}

function RefinePanel({ a, points, busy, onRefine, onRevert, onDone, previewRound, setPreviewRound }: {
  a: Annotation; points: Point[]; busy: boolean; onRefine: () => void; onRevert: (k: number) => void; onDone: () => void;
  previewRound: number | null; setPreviewRound: (k: number | null) => void;
}) {
  const rounds = a.masks_history.length;
  return (
    <>
      <h3>Refine mask · <span style={{ color: typeColor(a.object_type) }}>{a.object_type}</span> <span className="muted">frame {a.frame}</span></h3>
      <p className="muted">Add or change positive/negative clicks, then update. Repeat until the mask fits.</p>
      <div className="row">
        <button className="primary" disabled={busy || !points.some((p) => p.positive)} onClick={onRefine}>
          {busy ? "Updating…" : "Update mask"}
        </button>
        <button onClick={onDone} disabled={busy}>Done</button>
      </div>
      <div className="rounds">
        <span className="muted">Rounds (hover to compare, click to restore):</span>
        {a.masks_history.map((_, k) => (
          <button key={k} className={`pill ${k === rounds - 1 ? "on" : ""}`} disabled={busy}
            onMouseEnter={() => setPreviewRound(k)} onMouseLeave={() => setPreviewRound(null)}
            onClick={() => k !== rounds - 1 && onRevert(k)}>
            {k + 1}
          </button>
        ))}
      </div>
    </>
  );
}

function AnnotationRow({ a, pid, active, busy, onOpen, onRefine, onChanged }: {
  a: Annotation; pid: string; active: boolean; busy: boolean;
  onOpen: () => void; onRefine: () => void; onChanged: () => void;
}) {
  const [desc, setDesc] = useState(a.description);
  useEffect(() => setDesc(a.description), [a.description]);
  return (
    <li className={`ann ${active ? "active" : ""} ${a.confirmed ? "confirmed" : ""}`}>
      <div className="ann-head" onClick={onOpen}>
        <span className="swatch" style={{ background: typeColor(a.object_type) }} />
        <b>{a.object_type}</b>
        <span className="muted">frame {a.frame} · round {a.masks_history.length}</span>
        {a.confirmed && <span className="tag ok">confirmed</span>}
      </div>
      <input className="text small" placeholder="description" value={desc} onChange={(e) => setDesc(e.target.value)}
        onBlur={() => desc !== a.description && api.patch(pid, a.id, { description: desc }).then(onChanged)} />
      <div className="row">
        <button disabled={busy} onClick={onRefine}>Refine</button>
        <button disabled={busy} className={a.confirmed ? "" : "ok"}
          onClick={() => api.patch(pid, a.id, { confirmed: !a.confirmed }).then(onChanged)}>
          {a.confirmed ? "Unconfirm" : "Confirm mask"}
        </button>
        <button disabled={busy} className="danger" onClick={() => confirm(`Delete ${a.object_type}?`) && api.remove(pid, a.id).then(onChanged)}>Delete</button>
      </div>
    </li>
  );
}
