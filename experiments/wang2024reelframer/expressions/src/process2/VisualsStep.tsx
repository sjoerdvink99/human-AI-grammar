// Process 2
// P2.1 [model_1 generate]~ : premise_2 + script_2 -> visual_details_1
// P2.2 [tool compose]      : visual_details_1 -> image_prompts_1*
// P2.3 [model_3 generate]~ : image_prompts_1* -> character_images_1* + background_images_1*
// P2.4 [human modify]      : visual_details_1 -> visual_details_2
// P2.5 [tool compose]      : visual_details_2 -> image_prompts_2*
// P2.6 [model_3 generate]~ : image_prompts_2* -> character_images_2* + background_images_2*
import { useEffect, useState } from "react";
import { generateImages, post } from "../api";
import { clearAfter, type Project } from "../state";
import type { GeneratedImage, ImagePrompt, VisualDetails } from "../../shared/types";
import { composeImagePrompts } from "../../shared/tools";
import { Card, ImageCard, Status, useStep } from "../components/common";
import type { SetProject } from "../App";

const split = (imgs: GeneratedImage[]) => ({
  characters: imgs.filter((i) => i.key.startsWith("character:")),
  backgrounds: imgs.filter((i) => i.key.startsWith("background:")),
});

export function VisualsStep({ p, set, onNext }: { p: Project; set: SetProject; onNext: () => void }) {
  const gen = useStep();
  const apply = useStep();
  const latest = p.visual_details_2 ?? p.visual_details_1;
  const [draft, setDraft] = useState<VisualDetails | undefined>(latest);
  useEffect(() => setDraft(p.visual_details_2 ?? p.visual_details_1), [p.visual_details_1, p.visual_details_2]);
  const [compare, setCompare] = useState(false);

  const v = p.visual_details_2 ? 2 : 1;
  const chars = (v === 2 ? p.character_images_2 : p.character_images_1) ?? [];
  const bgs = (v === 2 ? p.background_images_2 : p.background_images_1) ?? [];
  const imagesBusy = [...chars, ...bgs].some((i) => i.status === "pending");

  /** P2.3 / P2.6: draw a collection, streaming results into the versioned image fields. */
  const draw = async (prompts: ImagePrompt[], version: 1 | 2, previous: GeneratedImage[]) => {
    const cKey = version === 1 ? "character_images_1" : "character_images_2";
    const bKey = version === 1 ? "background_images_1" : "background_images_2";
    await generateImages(
      prompts,
      (imgs) => {
        const s = split(imgs);
        set((prev) => ({ ...prev, [cKey]: s.characters, [bKey]: s.backgrounds }));
      },
      previous,
    );
  };

  const generate = () =>
    gen.run(async () => {
      const visual_details_1 = await post<VisualDetails>("/api/visual-details", { premise: p.premise_2, script: p.script_2 }); // P2.1
      const image_prompts_1 = composeImagePrompts(visual_details_1); // P2.2
      set((prev) => ({ ...clearAfter(prev, "matched_spans_2"), visual_details_1, image_prompts_1 }));
      await draw(image_prompts_1, 1, []); // P2.3
    });

  const applyEdits = () =>
    apply.run(async () => {
      const visual_details_2 = draft!; // P2.4
      const image_prompts_2 = composeImagePrompts(visual_details_2); // P2.5
      // images whose prompt did not change are carried forward rather than redrawn
      const previous = [
        ...(p.character_images_2 ?? p.character_images_1 ?? []),
        ...(p.background_images_2 ?? p.background_images_1 ?? []),
      ];
      set((prev) => ({ ...clearAfter(prev, "background_images_1"), visual_details_2, image_prompts_2 }));
      await draw(image_prompts_2, 2, previous); // P2.6
    });

  const redrawOne = (img: GeneratedImage) => {
    const version = v as 1 | 2;
    const prompts = (version === 2 ? p.image_prompts_2 : p.image_prompts_1) ?? [];
    const all = [...chars, ...bgs].filter((i) => i.key !== img.key);
    gen.run(() => draw(prompts, version, all));
  };

  const updDraft = (fn: (d: VisualDetails) => VisualDetails) => draft && setDraft(fn(draft));

  return (
    <>
      <Card
        step="P2 · visual details"
        title="Visual look"
        actions={
          <button className={p.visual_details_1 ? "" : "primary"} disabled={gen.busy || apply.busy || !p.script_2} onClick={generate}>
            {p.visual_details_1 ? "↻ Regenerate visual details" : "Generate visual details"}
          </button>
        }
      >
        {!p.script_2 && <p className="muted">Accept or edit the script first.</p>}
        <Status busy={gen.busy} error={gen.error} label="model_1 / model_3 are working on the visuals…" />
        {draft && (
          <div className="form">
            <label>
              Illustration style
              <textarea rows={2} value={draft.style} onChange={(e) => updDraft((d) => ({ ...d, style: e.target.value }))} />
            </label>
            <div className="label">Colour palette</div>
            <div className="palette">
              {draft.color_palette.map((c, i) => (
                <span key={i} className="pal">
                  <input
                    type="color"
                    value={/^#[0-9a-f]{6}$/i.test(c) ? c : "#888888"}
                    onChange={(e) => updDraft((d) => ({ ...d, color_palette: d.color_palette.map((x, j) => (j === i ? e.target.value : x)) }))}
                  />
                  <button className="icon" onClick={() => updDraft((d) => ({ ...d, color_palette: d.color_palette.filter((_, j) => j !== i) }))}>
                    ✕
                  </button>
                </span>
              ))}
              <button className="link" onClick={() => updDraft((d) => ({ ...d, color_palette: [...d.color_palette, "#888888"] }))}>
                + colour
              </button>
            </div>
            <div className="cols">
              <div>
                <h3>Characters</h3>
                {draft.characters.map((c, i) => (
                  <div key={i} className="sub-card">
                    <input value={c.name} placeholder="Name" onChange={(e) => updDraft((d) => ({ ...d, characters: d.characters.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) }))} />
                    <textarea rows={2} value={c.appearance} placeholder="Appearance" onChange={(e) => updDraft((d) => ({ ...d, characters: d.characters.map((x, j) => (j === i ? { ...x, appearance: e.target.value } : x)) }))} />
                    <textarea rows={2} value={c.clothing} placeholder="Clothing" onChange={(e) => updDraft((d) => ({ ...d, characters: d.characters.map((x, j) => (j === i ? { ...x, clothing: e.target.value } : x)) }))} />
                    <button className="link" onClick={() => updDraft((d) => ({ ...d, characters: d.characters.filter((_, j) => j !== i) }))}>remove</button>
                  </div>
                ))}
                <button className="link" onClick={() => updDraft((d) => ({ ...d, characters: [...d.characters, { name: "", appearance: "", clothing: "" }] }))}>
                  + character
                </button>
              </div>
              <div>
                <h3>Backgrounds</h3>
                {draft.backgrounds.map((b, i) => (
                  <div key={i} className="sub-card">
                    <input value={b.name} placeholder="Name" onChange={(e) => updDraft((d) => ({ ...d, backgrounds: d.backgrounds.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) }))} />
                    <textarea rows={2} value={b.description} placeholder="Description" onChange={(e) => updDraft((d) => ({ ...d, backgrounds: d.backgrounds.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) }))} />
                    <input value={b.lighting} placeholder="Lighting" onChange={(e) => updDraft((d) => ({ ...d, backgrounds: d.backgrounds.map((x, j) => (j === i ? { ...x, lighting: e.target.value } : x)) }))} />
                    <button className="link" onClick={() => updDraft((d) => ({ ...d, backgrounds: d.backgrounds.filter((_, j) => j !== i) }))}>remove</button>
                  </div>
                ))}
                <button className="link" onClick={() => updDraft((d) => ({ ...d, backgrounds: [...d.backgrounds, { name: "", description: "", lighting: "" }] }))}>
                  + background
                </button>
              </div>
            </div>
            <div className="row-actions">
              <span className="muted">
                Edits create visual details v2; only images whose prompt changed are redrawn.
              </span>
              <button className="primary" disabled={apply.busy || gen.busy || imagesBusy} onClick={applyEdits}>
                {JSON.stringify(draft) === JSON.stringify(latest) && !p.visual_details_2 ? "Accept visuals (no edits)" : "Apply edits & redraw images"}
              </button>
            </div>
            <Status busy={apply.busy} error={apply.error} label="model_3 is redrawing changed images…" />
          </div>
        )}
      </Card>

      {(chars.length > 0 || bgs.length > 0) && (
        <Card
          step={`P2 · images v${v}`}
          title="Characters and backgrounds"
          actions={
            <>
              {p.character_images_2 && p.character_images_1 && (
                <button className={compare ? "on" : ""} onClick={() => setCompare(!compare)}>
                  Compare with v1
                </button>
              )}
              {p.character_images_2 && (
                <button className="primary" disabled={imagesBusy} onClick={onNext}>
                  Continue to storyboard →
                </button>
              )}
            </>
          }
        >
          {compare && p.character_images_1 && (
            <>
              <h3>v1</h3>
              <div className="gallery">
                {[...(p.character_images_1 ?? [])].map((i) => <ImageCard key={i.key} image={i} aspect="portrait" />)}
                {[...(p.background_images_1 ?? [])].map((i) => <ImageCard key={i.key} image={i} aspect="landscape" />)}
              </div>
              <h3>v2</h3>
            </>
          )}
          <h3>Characters</h3>
          <div className="gallery">
            {chars.map((i) => <ImageCard key={i.key} image={i} aspect="portrait" onRegenerate={() => redrawOne(i)} />)}
          </div>
          <h3>Backgrounds</h3>
          <div className="gallery">
            {bgs.map((i) => <ImageCard key={i.key} image={i} aspect="landscape" onRegenerate={() => redrawOne(i)} />)}
          </div>
        </Card>
      )}
    </>
  );
}
