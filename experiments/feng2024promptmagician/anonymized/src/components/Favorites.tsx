import { svgUrl } from "../api";
import type { GeneratedImage } from "../shared/types";

/** r40 — images the user chose to keep (process 8). */
export default function Favorites({ favorites, setFavorites }: { favorites: GeneratedImage[]; setFavorites: (f: GeneratedImage[]) => void }) {
  if (favorites.length === 0) return null;
  return (
    <footer className="favorites">
      <span className="label">★ Kept</span>
      {favorites.map((f, i) => (
        <div key={i} className="fav">
          <img src={svgUrl(f.svg)} alt="" />
          <a href={svgUrl(f.svg)} download={`image-${i + 1}.svg`} title="Download SVG">
            ⤓
          </a>
          <button className="x" onClick={() => setFavorites(favorites.filter((_, j) => j !== i))} title="Remove">
            ×
          </button>
        </div>
      ))}
    </footer>
  );
}
