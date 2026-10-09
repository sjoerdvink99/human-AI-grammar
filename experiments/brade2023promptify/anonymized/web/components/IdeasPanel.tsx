// Processes 1, 2, 3: theme (r1) -> ideas (r3*) / idea board (r4) -> chosen idea (r5); feedback (r6) loop.
import type { Store } from '../state';
import { runIdeation, runIdeaRevision } from '../flows';
import { Section, Spinner, Chip, type Runner } from '../ui';

export function IdeasPanel({ store, runner }: { store: Store; runner: Runner }) {
  const { state: s, update } = store;
  const board = s.ideaBoards[s.boardIndex];
  return (
    <Section step="1" title="Theme & ideas">
      <form className="row" onSubmit={(e) => { e.preventDefault(); runner.run('ideas', () => runIdeation(store)); }}>
        <input value={s.theme} placeholder="Theme, e.g. 'quiet mornings by the sea'" onChange={(e) => update(() => ({ theme: e.target.value }))} />
        <button disabled={runner.busy.ideas || !s.theme.trim()}>{runner.busy.ideas ? <Spinner /> : 'Brainstorm'}</button>
      </form>
      {board && (
        <>
          {s.ideaBoards.length > 1 && (
            <div className="versions">
              Idea lists:{' '}
              {s.ideaBoards.map((b, i) => (
                <button key={i} className={`link${i === s.boardIndex ? ' current' : ''}`}
                  onClick={() => update((cur) => ({ boardIndex: i, chosenIdea: cur.ideaBoards[i].ideas.includes(cur.chosenIdea) ? cur.chosenIdea : cur.ideaBoards[i].ideas[0] }))}>v{b.version}</button>
              ))}
            </div>
          )}
          <div className="chips ideas" aria-label="ideas">
            {board.ideas.map((idea) => (
              <Chip key={idea} active={idea === s.chosenIdea} onClick={() => update(() => ({ chosenIdea: idea }))}>{idea}</Chip>
            ))}
          </div>
          <form className="row" onSubmit={(e) => { e.preventDefault(); runner.run('revise', () => runIdeaRevision(store)); }}>
            <input value={s.ideaFeedback} placeholder="Feedback on these ideas, e.g. 'more whimsical, fewer animals'"
              onChange={(e) => update(() => ({ ideaFeedback: e.target.value }))} />
            <button disabled={runner.busy.revise || !s.ideaFeedback.trim()}>{runner.busy.revise ? <Spinner /> : 'Revise ideas'}</button>
          </form>
        </>
      )}
    </Section>
  );
}
