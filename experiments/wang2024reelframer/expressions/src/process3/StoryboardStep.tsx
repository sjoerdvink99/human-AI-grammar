// Process 3
// P3.1 [model_1 generate]~ : script_2 + visual_details_2 + character_images_2* + background_images_2* -> shot_descriptions_1*
// P3.2 [tool compose]      : shot_descriptions_1* (+ visual details, reference images) -> shot_image_prompts_1*
// P3.3 [model_3 generate]~ : shot_image_prompts_1* -> shot_images_1*
// P3.4 [tool compose]      : script_2 + shot_descriptions_1* + shot_images_1* -> storyboard_1
import { generateImages, post } from "../api";
import { clearAfter, type Project } from "../state";
import type { ShotDescription } from "../../shared/types";
import { composeShotImagePrompts, composeStoryboard, storyboardToHtml } from "../../shared/tools";
import { Card, ImageCard, Status, svgUrl, useStep } from "../components/common";
import type { SetProject } from "../App";

export function StoryboardStep({ p, set }: { p: Project; set: SetProject }) {
  const step = useStep();
  const ready = !!(p.script_2 && p.visual_details_2 && p.character_images_2 && p.background_images_2);

  const finish = (prev: Project): Project => ({
    ...prev,
    storyboard_1: composeStoryboard(prev.script_2!, prev.shot_descriptions_1!, prev.shot_images_1 ?? [], {
      title: prev.premise_2?.title ?? "Storyboard",
      logline: prev.premise_2?.logline,
      style: prev.visual_details_2!.style,
    }),
  }); // P3.4

  const run = () =>
    step.run(async () => {
      const vd = p.visual_details_2!;
      const shot_descriptions_1 = await post<ShotDescription[]>("/api/shots", {
        script: p.script_2,
        visual_details: vd,
        character_images: p.character_images_2!.filter((i) => i.svg).map((i) => i.name),
        background_images: p.background_images_2!.filter((i) => i.svg).map((i) => i.name),
      }); // P3.1
      const shot_image_prompts_1 = composeShotImagePrompts(shot_descriptions_1, vd, p.character_images_2!, p.background_images_2!); // P3.2
      set((prev) => ({ ...clearAfter(prev, "background_images_2"), shot_descriptions_1, shot_image_prompts_1 }));
      await generateImages(shot_image_prompts_1, (shot_images_1) => set((prev) => ({ ...prev, shot_images_1 }))); // P3.3
      set(finish);
    });

  const redraw = (key: string) =>
    step.run(async () => {
      const prompts = p.shot_image_prompts_1 ?? [];
      const keep = (p.shot_images_1 ?? []).filter((i) => i.key !== key);
      await generateImages(prompts, (shot_images_1) => set((prev) => ({ ...prev, shot_images_1 })), keep);
      set(finish);
    });

  const download = () => {
    const blob = new Blob([storyboardToHtml(p.storyboard_1!)], { type: "text/html" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(p.storyboard_1!.title || "storyboard").replace(/[^\w-]+/g, "_")}.html`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const shots = p.shot_descriptions_1 ?? [];
  const images = p.shot_images_1 ?? [];
  return (
    <>
      <Card
        step="P3 · shots"
        title="Shots"
        actions={
          <button className="primary" disabled={!ready || step.busy} onClick={run}>
            {shots.length ? "↻ Regenerate shots & frames" : "Generate shots & frames"}
          </button>
        }
      >
        {!ready && <p className="muted">Accept the visuals in tab 3 first.</p>}
        {ready && !shots.length && (
          <p className="muted">model_1 will break the script into shots using your characters and backgrounds; model_3 then draws each frame.</p>
        )}
        <Status busy={step.busy} error={step.error} label="Generating shots and storyboard frames…" />
        {shots.length > 0 && (
          <div className="shots">
            {shots.map((s) => {
              const img = images.find((i) => i.key === `shot:${s.shot_number}`);
              return (
                <div key={s.shot_number} className="shot">
                  {img ? (
                    <ImageCard image={img} aspect="landscape" onRegenerate={step.busy ? undefined : () => redraw(img.key)} />
                  ) : (
                    <div className="ph">waiting…</div>
                  )}
                  <div className="shot-meta">
                    <b>Shot {s.shot_number}</b> · {s.camera} · {s.duration_seconds}s
                    <div className="muted">
                      {s.background}
                      {s.characters.length ? ` — ${s.characters.join(", ")}` : ""}
                    </div>
                    <p>{s.action}</p>
                    {s.narration && <p className="narration">{s.narration}</p>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {p.storyboard_1 && (
        <Card
          step="P3 · storyboard"
          title={p.storyboard_1.title}
          actions={
            <button className="primary" onClick={download}>
              ⬇ Export storyboard (HTML)
            </button>
          }
        >
          {p.storyboard_1.logline && <p>{p.storyboard_1.logline}</p>}
          <div className="filmstrip">
            {p.storyboard_1.shots.map((s) => (
              <div key={s.shot_number} className="frame-sm">
                {s.svg ? <img src={svgUrl(s.svg)} alt={`Shot ${s.shot_number}`} /> : <div className="ph">—</div>}
                <small>
                  {s.shot_number}. {s.narration || s.action}
                </small>
              </div>
            ))}
          </div>
          <p className="muted">
            Total running time ≈ {p.storyboard_1.shots.reduce((a, s) => a + s.duration_seconds, 0)} s · {p.storyboard_1.shots.length} shots
          </p>
        </Card>
      )}
    </>
  );
}
