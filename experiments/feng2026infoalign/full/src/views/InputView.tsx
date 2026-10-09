// Input view — starting state of process 1: source_text_1 + story_goal_1.
import { useState } from 'react';
import type { Store, ViewId } from '../App.tsx';
import { api } from '../api.ts';
import { emptyProject } from '../state.ts';
import { TaskStatus, useTask } from '../components/Task.tsx';
import { SAMPLE_DOC, SAMPLE_GOAL } from '../sample.ts';

export function InputView({ store, go }: { store: Store; go: (v: ViewId) => void }) {
  const { project, update, get } = store;
  const task = useTask();
  const [drag, setDrag] = useState(false);

  const readFile = async (f: File) => {
    if (!/\.(txt|md|markdown|csv|html?)$/i.test(f.name) && !f.type.startsWith('text/')) {
      alert('Please upload a plain-text document (.txt, .md, .csv, .html).');
      return;
    }
    let text = await f.text();
    if (/\.html?$/i.test(f.name)) text = new DOMParser().parseFromString(text, 'text/html').body.innerText;
    update({ sourceText: text, sourceName: f.name });
  };

  /** Process 1, model steps: P1.1 extract story pieces + links, then P1.2 extract story units + insight labels. */
  const construct = () =>
    task.run('Extracting story pieces and narrative links', async () => {
      const { sourceText, storyGoal } = get();
      const { pieces, links } = await api.extractStoryPieces(sourceText, storyGoal);
      // a new story invalidates everything downstream
      update({ ...emptyProject(), sourceText, sourceName: get().sourceName, storyGoal, storyPieces: pieces, storyLinks: links });
      task.step('Extracting story units and insight labels');
      const { units } = await api.extractStoryUnits(sourceText, storyGoal, pieces, links);
      update({ storyUnits: units, extractedStory: { pieces, units } });
      go('story');
    });

  const words = project.sourceText.trim() ? project.sourceText.trim().split(/\s+/).length : 0;

  return (
    <div className="input-view">
      <section className="panel grow">
        <div className="panel-head">
          <h2>Document</h2>
          <div className="row">
            <span className="muted">{project.sourceName || (words ? 'pasted text' : '')} {words ? `· ${words} words` : ''}</span>
            <label className="button ghost">
              Upload…
              <input type="file" hidden accept=".txt,.md,.markdown,.csv,.html,.htm,text/*" onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} />
            </label>
            <button className="ghost" onClick={() => update({ sourceText: SAMPLE_DOC, sourceName: 'sample: urban cycling report', storyGoal: SAMPLE_GOAL })}>
              Load sample
            </button>
          </div>
        </div>
        <textarea
          className={`doc ${drag ? 'drag' : ''}`}
          placeholder="Paste a long or unstructured document here, or drop a text file…"
          value={project.sourceText}
          onChange={(e) => update({ sourceText: e.target.value })}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]);
          }}
        />
      </section>
      <aside className="panel side">
        <h2>Story goal</h2>
        <p className="muted">What should the infographic tell, and for whom?</p>
        <textarea
          className="goal"
          placeholder="e.g. Show city council members why investing in protected bike lanes pays off"
          value={project.storyGoal}
          onChange={(e) => update({ storyGoal: e.target.value })}
        />
        <button className="primary big" disabled={!project.sourceText.trim() || !!task.running} onClick={construct}>
          {project.storyPieces.length ? 'Reconstruct story' : 'Construct story'} →
        </button>
        {project.storyPieces.length > 0 && !task.running && (
          <p className="muted small">Reconstructing replaces the current story and everything built on it.</p>
        )}
        <TaskStatus task={task} onRetry={construct} />
      </aside>
    </div>
  );
}
