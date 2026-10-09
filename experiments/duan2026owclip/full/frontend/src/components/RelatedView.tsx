import { useEffect, useState } from "react";
import { api, CropItem, cropUrl } from "../api";
import CropGrid from "./CropGrid";

interface Props {
  version: number;
  onSelection: (items: CropItem[]) => void;
  onError: (e: unknown) => void;
}

/**
 * Process 3: [tool_2 select] sampled_images_1 → [human select] seed_image_1
 * → [tool_2 match] related_images_1 (100 nearest by CLIP cosine).
 */
export default function RelatedView({ version, onSelection, onError }: Props) {
  const [seed, setSeed] = useState(1);
  const [sampled, setSampled] = useState<CropItem[]>([]);
  const [seedImage, setSeedImage] = useState<CropItem | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.sample(seed).then(setSampled).catch(onError);
  }, [seed, version]);

  const pick = (c: CropItem) => {
    setSeedImage(c);
    setLoading(true);
    api
      .related(c.id)
      .then(onSelection)
      .catch(onError)
      .finally(() => setLoading(false));
  };

  return (
    <div>
      <div className="toolbar">
        <button onClick={() => setSeed((s) => s + 1)}>Show another sample</button>
        <span className="muted small">Click a promising example to retrieve its 100 most similar unknown crops.</span>
      </div>
      <CropGrid
        items={sampled}
        size={58}
        onClick={pick}
        mark={(c) => (c.id === seedImage?.id ? "active" : "none")}
        empty="No unknown crops yet — process images first."
        maxHeight={300}
      />
      {seedImage && (
        <div className="seed-row">
          <img src={cropUrl(seedImage.id)} alt="seed" />
          <span className="small">
            Seed image <b>#{seedImage.id}</b> {loading ? "— retrieving related images…" : "— related images below"}
          </span>
        </div>
      )}
    </div>
  );
}
