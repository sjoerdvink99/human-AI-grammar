// Process 8 (second half): selected image r22 -> caption r23 -> matched keywords r24* -> suggestions r25* -> picks r26 -> rewrite r16.
import { useEffect } from 'react';
import type { Store } from '../state';
import { analyzeSelected, runImageRefine } from '../flows';
import { composeSuggestions } from '../tools/clusters';
import { Section, Spinner, Chip, svgUrl, toggle, type Runner } from '../ui';

export function Inspector({ store, runner, analysisBusy }: { store: Store; runner: Runner; analysisBusy: boolean }) {
  const { state: s, update } = store;
  const im = s.images.find((x) => x.id === s.selectedImageId);
  const caption = im ? s.captions[im.id] : undefined;
  const keywords = im ? s.keywords[im.id] : undefined;

  useEffect(() => {
    if (im && (!caption || !keywords) && !analysisBusy) runner.run('inspect', () => analyzeSelected(store, im.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [im?.id, analysisBusy]);

  if (!im) return <Section title="Selected image"><p className="muted small">Click an image on the map to inspect it and refine the prompt from it.</p></Section>;
  const suggestions = caption && keywords ? composeSuggestions(s.prompt, keywords, caption) : [];

  return (
    <Section title="Selected image" aside={<button className="link" onClick={() => update(() => ({ selectedImageId: null }))}>close</button>}>
      <img className="inspect-img" src={svgUrl(im.svg)} alt={caption ?? 'selected image'} />
      <div className="small"><span className="tag">prompt</span> {im.prompt}</div>
      {im.negative && <div className="small"><span className="tag">avoid</span> {im.negative}</div>}
      <div className="small"><span className="tag">caption</span> {caption ?? <Spinner label=" captioning" />}</div>
      {keywords && <div className="chips">{keywords.map((k) => <span key={k} className="kw">{k}</span>)}</div>}
      {suggestions.length > 0 && (
        <>
          <div className="muted small">Pick aspects of this image to carry into the prompt:</div>
          <div className="chips">
            {suggestions.map((t) => (
              <Chip key={t} active={s.suggestionPicks.includes(t)} onClick={() => update((cur) => ({ suggestionPicks: toggle(cur.suggestionPicks, t) }))}>{t}</Chip>
            ))}
          </div>
          <button disabled={!s.suggestionPicks.length || runner.busy.refineImage}
            onClick={() => runner.run('refineImage', () => runImageRefine(store))}>
            {runner.busy.refineImage ? <Spinner label=" rewriting" /> : 'Rewrite prompt with selected'}
          </button>
        </>
      )}
    </Section>
  );
}
