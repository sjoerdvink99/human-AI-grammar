import { post } from '../api';
import { ErrorNote, GenButton, Step, Svg, useAsync } from '../components';
import { composePictureBook } from '../compose';
import type { BookPage } from '../types';
import type { StageProps } from './Process1';

const TITLE = 'My New Dream';

/** Process 5 — meditation_text -> scene segments -> page prompts -> page images -> [tool compose] picture book. */
export default function Process5({ s, update }: StageProps) {
  const book = useAsync();
  const pages = s.bookPages ?? [];

  const make = () =>
    book.run(async () => {
      update({ bookPages: undefined, pictureBook: undefined });
      // [model_1 decompose]~
      const { sceneSegments } = await post<{ sceneSegments: string[] }>('/api/scene-segments', { meditationText: s.meditationText });
      update({ bookPages: sceneSegments.map((segment) => ({ segment })) });
      // [model_1 expand]~
      const { bookImagePrompts } = await post<{ bookImagePrompts: string[] }>('/api/book-image-prompts', { sceneSegments });
      let withPrompts: BookPage[] = sceneSegments.map((segment, i) => ({ segment, imagePrompt: bookImagePrompts[i] }));
      update({ bookPages: withPrompts });
      // [model_2 generate]~
      const { bookImages } = await post<{ bookImages: (string | null)[] }>('/api/book-images', { bookImagePrompts });
      withPrompts = withPrompts.map((p, i) => ({ ...p, image: bookImages[i] ?? undefined }));
      // [tool compose]
      update({ bookPages: withPrompts, pictureBook: composePictureBook(TITLE, withPrompts) });
    });

  const download = () => {
    if (!s.pictureBook) return;
    const url = URL.createObjectURL(new Blob([s.pictureBook], { type: 'text/html' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'my-new-dream.html';
    a.click();
    URL.revokeObjectURL(url);
  };
  const open = () => {
    if (!s.pictureBook) return;
    window.open(URL.createObjectURL(new Blob([s.pictureBook], { type: 'text/html' })), '_blank');
  };

  return (
    <>
      <Step who="model_1" op="decompose ~ · expand ~" title="Split the meditation into pages" done={pages.length > 0}>
        <GenButton busy={book.busy} onClick={make} label="Make a picture book" regenerate={!!s.pictureBook} />
        <ErrorNote error={book.error} />
        {pages.length > 0 && (
          <ol className="segments">
            {pages.map((p, i) => (
              <li key={i}>
                <p>{p.segment}</p>
                {p.imagePrompt && <p className="muted small">🎨 {p.imagePrompt}</p>}
              </li>
            ))}
          </ol>
        )}
      </Step>

      {(s.pictureBook || (book.busy && pages.some((p) => p.imagePrompt))) && (
        <Step who="tool" op="compose" title="Picture book" done={!!s.pictureBook}>
          {!s.pictureBook ? (
            <p className="hint">Illustrating {pages.length} pages… (this can take a few minutes)</p>
          ) : (
            <>
              <div className="row">
                <button className="primary" onClick={open}>Open book</button>
                <button className="secondary" onClick={download}>Download HTML</button>
              </div>
              <div className="book">
                {pages.map((p, i) => (
                  <figure key={i} className="book-page">
                    {p.image ? <Svg svg={p.image} /> : <div className="missing">illustration unavailable</div>}
                    <figcaption>{p.segment}</figcaption>
                  </figure>
                ))}
              </div>
            </>
          )}
        </Step>
      )}
    </>
  );
}
