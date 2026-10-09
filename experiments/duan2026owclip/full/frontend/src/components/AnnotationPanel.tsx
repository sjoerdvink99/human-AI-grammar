import { useEffect, useState } from "react";
import { api, Job, NewClass } from "../api";
import FilterPanel from "./FilterPanel";
import PhrasePanel from "./PhrasePanel";

interface Props {
  name: string | null;
  job: Job;
  version: number;
  refresh: () => void;
  onError: (e: unknown) => void;
}

/** Dual-modal annotation of the active class (processes 4 and 5) and the trigger for process 6. */
export default function AnnotationPanel({ name, job, version, refresh, onError }: Props) {
  const [cls, setCls] = useState<NewClass | null>(null);

  const load = () => {
    if (!name) return setCls(null);
    api.getClass(name).then(setCls).catch(onError);
  };
  useEffect(load, [name, version]);

  // poll while the language model is generating (the `~` step)
  useEffect(() => {
    if (cls?.phrase_status !== "generating") return;
    const t = setInterval(() => {
      api
        .getClass(cls.name)
        .then((c) => {
          setCls(c);
          if (c.phrase_status !== "generating") refresh();
        })
        .catch(onError);
    }, 1200);
    return () => clearInterval(t);
  }, [cls?.name, cls?.phrase_status]);

  if (!name || !cls) {
    return (
      <div className="panel-body empty-state">
        <p>Name a potential class in the Discovery panel, or pick one from the class list.</p>
        <p className="muted small">
          Naming a class starts phrase generation (language model) and image-to-class similarity scoring (vision-language model).
        </p>
      </div>
    );
  }

  const training = job.running && job.kind === "train";
  const canTrain = !cls.trained && cls.selected_phrases.length > 0 && cls.curated_simple.length + cls.curated_hard.length > 0;

  return (
    <div className="panel-body">
      <div className="class-title">
        <h2>{cls.name}</h2>
        <span className={`chip ${cls.trained ? "ok" : ""}`}>{cls.trained ? "trained — read only" : `named via ${cls.origin}`}</span>
        {!cls.trained && (
          <button
            className="link danger"
            onClick={() => {
              if (confirm(`Discard class “${cls.name}”?`))
                api.deleteClass(cls.name).then(refresh).catch(onError);
            }}
          >
            discard
          </button>
        )}
      </div>
      <PhrasePanel cls={cls} onChange={setCls} reload={load} onError={onError} />
      <FilterPanel
        cls={cls}
        version={version}
        onCurated={(s, h) => {
          setCls((c) => (c ? { ...c, curated_simple: s, curated_hard: h } : c));
          refresh();
        }}
        onError={onError}
      />
      <section className="train-box">
        <h3>Incremental tuning</h3>
        <p className="small">
          {cls.selected_phrases.length} phrases → averaged text-prompt initialisation · {cls.curated_simple.length} Simple images →
          crop augmentation with completeness-dependent targets · {cls.curated_hard.length} Hard images kept as-is. Base model
          parameters stay frozen.
        </p>
        <button className="primary" disabled={!canTrain || job.running} onClick={() => api.train(cls.name).then(refresh).catch(onError)}>
          {training ? "Training…" : cls.trained ? "Already trained" : `Train “${cls.name}”`}
        </button>
        {!canTrain && !cls.trained && (
          <span className="muted small"> Select at least one phrase and keep at least one image.</span>
        )}
        {cls.trained && cls.training_summary.training_crops !== undefined && (
          <div className="small muted">
            {cls.training_summary.training_crops} training crops ({cls.training_summary.positive_sources} source images) ·{" "}
            {cls.training_summary.negatives} negatives · {cls.training_summary.seconds}s · text prompt moved to cosine{" "}
            {cls.training_summary.init_vs_tuned_cosine} of its initialisation
          </div>
        )}
      </section>
    </div>
  );
}
