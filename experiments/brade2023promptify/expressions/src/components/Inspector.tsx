// P8 second half: selected_image → model_5 caption~ → model_4 match → compose image_modifiers →
//   human select modifier → compose integration_query → model_1 modify~ → image_prompt (loop to generate).
// P14: inspected_image → extract cluster_modifiers / unique_cluster_modifiers → human select →
//   compose cluster_integration_query → model_1 modify~ → image_prompt_4.
import { useEffect, useState } from 'react';
import { api, svgUrl } from '../api';
import { captionAndMatch, useAnalysisStatus, useCanvasModel } from '../analysis';
import { useStore } from '../store';
import { composeImageModifiers, extractForCluster } from '../../shared/modifiers';
import { clusterColor } from '../colors';
import { Spinner } from './Spinner';

export function Inspector() {
  const { images, selectedImageId, imageCaptions, imageKeywords, imagePrompt, setImagePrompt } = useStore();
  const { clusters, clusterModifierSets, uniqueClusterModifierSets } = useCanvasModel();
  useAnalysisStatus();
  const image = images.find((im) => im.id === selectedImageId);
  const [integrating, setIntegrating] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastChange, setLastChange] = useState<{ before: string; after: string; modifier: string } | null>(null);

  // P8: caption + match on selection when the image has not been described yet.
  useEffect(() => {
    if (image && !useStore.getState().imageKeywords[image.id]) void captionAndMatch([image]);
    setError(null);
  }, [image?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!image) {
    return (
      <section className="panel">
        <h2>Inspector</h2>
        <p className="hint">Select an image on the canvas to see its caption, matching keywords and the keywords of its cluster.</p>
      </section>
    );
  }

  const caption = imageCaptions[image.id];
  const matched = imageKeywords[image.id];
  const imageModifiers = matched ? composeImageModifiers(matched, imagePrompt) : null; // P8 tool_1 compose
  const cluster = clusters[image.id];
  const { clusterModifiers, uniqueClusterModifiers } = extractForCluster(cluster, clusterModifierSets, uniqueClusterModifierSets, imagePrompt); // P14 extract
  const clusterCount = new Set(Object.values(clusters)).size;

  const integrate = async (modifier: string, source: 'image' | 'cluster') => {
    if (!imagePrompt.trim()) { setError('Write or choose an image prompt first.'); return; }
    setIntegrating(modifier);
    setError(null);
    try {
      const before = imagePrompt;
      const res = await api.integrate({ imagePrompt, modifier, source });
      setImagePrompt(res.imagePrompt, source === 'image' ? 'image-modifier' : 'cluster-modifier', modifier);
      setLastChange({ before, after: res.imagePrompt, modifier });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setIntegrating(null);
    }
  };

  const chips = (list: string[], source: 'image' | 'cluster') => (
    <div className="chips">
      {list.map((m) => (
        <button key={m} className="chip" disabled={!!integrating} onClick={() => void integrate(m, source)} title={`Add “${m}” to the prompt`}>
          {integrating === m ? <Spinner /> : '+'} {m}
        </button>
      ))}
    </div>
  );

  return (
    <section className="panel inspector">
      <h2>Inspector</h2>
      <img className="preview" src={svgUrl(image.svg)} alt={caption ?? image.prompt} />
      <p className="meta"><strong>Prompt:</strong> {image.prompt}</p>
      {image.negative && <p className="meta"><strong>Negative:</strong> {image.negative}</p>}
      <p className="meta"><strong>Seed:</strong> {image.seed}</p>
      <p className="caption">{caption ?? <Spinner label="Describing image…" />}</p>

      <h3>Keywords from this image</h3>
      {imageModifiers === null ? <Spinner label="Matching keywords…" /> : imageModifiers.length ? chips(imageModifiers, 'image') : <p className="hint">All matching keywords are already in the prompt.</p>}

      {clusterCount > 1 && cluster !== undefined && (
        <>
          <h3><span className="dot" style={{ background: clusterColor(cluster) }} /> Cluster {cluster + 1}</h3>
          <h4>Only in this cluster</h4>
          {uniqueClusterModifiers.length ? chips(uniqueClusterModifiers, 'cluster') : <p className="hint">No keywords unique to this cluster yet.</p>}
          <h4>Common in this cluster</h4>
          {clusterModifiers.length ? chips(clusterModifiers, 'cluster') : <p className="hint">No shared keywords yet.</p>}
        </>
      )}
      {error && <p className="error">{error}</p>}
      {lastChange && (
        <div className="change">
          <p><strong>Added “{lastChange.modifier}”.</strong> The prompt was updated — generate again to see the effect.</p>
          <button className="link" onClick={() => { setImagePrompt(lastChange.before, 'revert'); setLastChange(null); }}>Undo</button>
        </div>
      )}
    </section>
  );
}
