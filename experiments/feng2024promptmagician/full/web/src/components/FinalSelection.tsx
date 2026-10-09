import type { GeneratedImage } from "../../../shared/types";

/** Process 8: choose final_image_1 from all generated images (every round). */
export function FinalSelection({ images, finalImage, setFinalImage }: {
  images: GeneratedImage[]; finalImage: GeneratedImage | null; setFinalImage: (g: GeneratedImage | null) => void;
}) {
  if (!images.length) return null;
  return (
    <section className="panel">
      <h2>Final image</h2>
      {finalImage ? (
        <div className="final">
          <img src={finalImage.url} alt={finalImage.prompt} />
          <p>{finalImage.prompt}</p>
          <div className="muted">round {finalImage.round} · guidance {finalImage.params.guidanceScale} · seed {finalImage.params.seed}</div>
          <a href={finalImage.url} download={`${finalImage.id}.svg`}>Download SVG</a>{" "}
          <button className="link" onClick={() => setFinalImage(null)}>change</button>
        </div>
      ) : (
        <>
          <p className="hint">When you are satisfied, pick one generated image (from any round) as your final creation.</p>
          <div className="final-grid">
            {images.map((g) => (
              <button key={g.id + g.url} className="thumb" onClick={() => setFinalImage(g)} title={`${g.id} · ${g.prompt} · cfg ${g.params.guidanceScale}`}>
                <img src={g.url} alt="" />
                <span>{g.id}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
