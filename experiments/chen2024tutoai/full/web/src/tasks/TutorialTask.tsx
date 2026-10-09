// P4.8 [tool_3 translate]: all edited components -> tutorial_1 (mixed-media tutorial)
import { useEffect } from 'react';
import { getState, setState, useAppState } from '../store';
import { buildTutorial, tutorialToHtml } from '../lib/tutorial';
import { composeDependencies } from '../lib/graph';
import { TutorialView } from '../TutorialView';

export function translate() {
  const s = getState();
  const steps = s.steps_2 ?? [];
  const thumbs: Record<string, string> = {};
  for (const [id, k] of Object.entries(s.thumbnails_1)) if (s.frames[k]) thumbs[id] = s.frames[k].dataUrl;
  const objects = s.objects_2 ?? [];
  const tutorial = buildTutorial({
    title: s.title,
    videoName: s.video_1?.name ?? '',
    steps,
    thumbnails: thumbs,
    objects,
    objectImages: s.object_images_1,
    stepObjects: s.step_objects_2 ?? [],
    dependencies: s.dependencies_3 ?? composeDependencies(steps, s.step_objects_2 ?? []),
  });
  setState({ tutorial_1: tutorial });
}

function download(name: string, content: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
}

export function TutorialTask() {
  const s = useAppState();
  useEffect(() => { translate(); }, []);
  if (!s.tutorial_1) return null;
  const t = s.tutorial_1;
  const project = () => {
    const st = getState();
    const { videoFile, frames, ...rest } = st;
    void videoFile; void frames;
    return JSON.stringify({ ...rest, video_1: st.video_1 && { ...st.video_1, url: undefined } }, null, 2);
  };
  return (
    <div>
      <div className="row">
        <button onClick={translate}>↻ Rebuild from current edits</button>
        <button onClick={() => download(`${t.title.replace(/\W+/g, '-')}.html`, tutorialToHtml(t), 'text/html')}>Export HTML</button>
        <button onClick={() => download('tutorial.json', JSON.stringify(t, null, 2), 'application/json')}>Export tutorial JSON</button>
        <button onClick={() => download('project.json', project(), 'application/json')}>Export all components (JSON)</button>
      </div>
      <p className="muted small">The exported HTML embeds images and points to the video as <code>{t.videoName}</code> in the same folder.</p>
      <TutorialView t={t} />
    </div>
  );
}
