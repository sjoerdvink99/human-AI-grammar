import { useEffect, useState } from 'react';
import type { AppState, Essay, FeedbackRequest, RetrievedPassage } from '../../shared/types';
import { editSimilarity } from '../../shared/similarity';
import { api } from '../api';

interface Props {
  state: AppState;
  essay: Essay;
  run: (p: Promise<AppState>) => Promise<AppState | undefined>;
  essaySnippets: string[];
  setEssaySnippets: (s: string[]) => void;
  rubricSnippets: string[];
  setRubricSnippets: (s: string[]) => void;
  onOpenRubric: () => void;
}

/**
 * process 6: Compose and Approve Personalized Feedback.
 * human select (snippets) → human specify (request) → tool_3 match → model_1 generate~ (drafts)
 * → human select (draft) → human modify → tool_1 evaluate (ai_similarity) → human evaluate (approval) → tool_1 execute (record)
 */
export default function FeedbackPanel(p: Props) {
  const { state, essay } = p;
  const [request, setRequest] = useState<FeedbackRequest>('improvement'); // feedback_request_1
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passages, setPassages] = useState<RetrievedPassage[]>([]); // retrieved_passages_1*
  const [drafts, setDrafts] = useState<string[]>([]); // feedback_drafts_1*
  const [selectedDraft, setSelectedDraft] = useState<string | null>(null); // feedback_1
  const [edited, setEdited] = useState(''); // feedback_2
  const [approved, setApproved] = useState(false); // approval_1

  useEffect(() => {
    setDrafts([]);
    setPassages([]);
    setSelectedDraft(null);
    setEdited('');
    setApproved(false);
  }, [essay.id]);

  const aiSimilarity = selectedDraft !== null ? editSimilarity(selectedDraft, edited) : null; // ai_similarity_1
  const recorded = state.recordedFeedback.filter((f) => f.essayId === essay.id);

  const generate = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await api.drafts({ essayId: essay.id, essaySnippets: p.essaySnippets, rubricSnippets: p.rubricSnippets, request });
      setPassages(r.passages);
      setDrafts(r.drafts);
      setSelectedDraft(null);
      setApproved(false);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const record = async () => {
    if (selectedDraft === null) return;
    const s = await p.run(
      api.record({
        essayId: essay.id,
        text: edited,
        sourceDraft: selectedDraft,
        request,
        essaySnippets: p.essaySnippets,
        rubricSnippets: p.rubricSnippets,
        approved,
      }),
    );
    if (s) {
      setDrafts([]);
      setSelectedDraft(null);
      setEdited('');
      setApproved(false);
      p.setEssaySnippets([]);
      p.setRubricSnippets([]);
    }
  };

  return (
    <div className="feedback">
      <section>
        <h4>1 · Student excerpts</h4>
        {p.essaySnippets.length === 0 && <p className="small muted">Select text in the essay, then click “Add excerpt to feedback”.</p>}
        <ul className="snippets">
          {p.essaySnippets.map((s) => (
            <li key={s}>
              “{s}” <button className="link" onClick={() => p.setEssaySnippets(p.essaySnippets.filter((x) => x !== s))}>×</button>
            </li>
          ))}
        </ul>
        <h4>Rubric descriptors</h4>
        {p.rubricSnippets.length === 0 && (
          <p className="small muted">
            Tick descriptors in the <button className="link" onClick={p.onOpenRubric}>Rubric panel</button>.
          </p>
        )}
        <ul className="snippets">
          {p.rubricSnippets.map((s) => (
            <li key={s}>
              {s} <button className="link" onClick={() => p.setRubricSnippets(p.rubricSnippets.filter((x) => x !== s))}>×</button>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h4>2 · Kind of feedback</h4>
        <div className="seg">
          <button className={request === 'justification' ? 'seg-btn active' : 'seg-btn'} onClick={() => setRequest('justification')}>
            Justification
          </button>
          <button className={request === 'improvement' ? 'seg-btn active' : 'seg-btn'} onClick={() => setRequest('improvement')}>
            Improvement suggestion
          </button>
        </div>
        <button
          className="primary"
          disabled={loading || (p.essaySnippets.length === 0 && p.rubricSnippets.length === 0)}
          onClick={generate}
        >
          {drafts.length ? 'Regenerate drafts' : 'Generate drafts'}
        </button>
        {loading && (
          <p className="spinner-text small">
            <span className="spinner" /> {state.materials.length ? 'Retrieving course material and drafting…' : 'Drafting feedback…'}
          </p>
        )}
        {error && <p className="error-text">{error}</p>}
      </section>

      {(drafts.length > 0 || passages.length > 0) && (
        <section>
          {passages.length > 0 && (
            <details className="passages">
              <summary className="small">Supporting passages from learning materials ({passages.length})</summary>
              {passages.map((ps, i) => (
                <blockquote key={i} className="small">
                  <strong>{ps.materialName}</strong> <span className="muted">(relevance {ps.score.toFixed(2)})</span>
                  <br />
                  {ps.text}
                </blockquote>
              ))}
            </details>
          )}
          <h4>3 · Choose a draft</h4>
          {drafts.map((d, i) => (
            <div
              key={i}
              className={'draft' + (selectedDraft === d ? ' active' : '')}
              onClick={() => {
                setSelectedDraft(d);
                setEdited(d);
                setApproved(false);
              }}
            >
              <span className="muted small">Option {i + 1}</span>
              <p>{d}</p>
            </div>
          ))}
        </section>
      )}

      {selectedDraft !== null && (
        <section>
          <h4>4 · Revise and approve</h4>
          <textarea
            rows={7}
            value={edited}
            onChange={(e) => {
              setEdited(e.target.value);
              setApproved(false);
            }}
          />
          {aiSimilarity !== null && (
            <div className="similarity">
              <span className="small">Similarity to AI draft:</span>
              <div className="meter">
                <div style={{ width: `${aiSimilarity * 100}%`, background: aiSimilarity > 0.8 ? '#d9822b' : '#2e9e6a' }} />
              </div>
              <strong className="small">{Math.round(aiSimilarity * 100)}%</strong>
              <span className="muted small">{aiSimilarity > 0.8 ? 'mostly AI wording' : aiSimilarity > 0.4 ? 'partly revised' : 'largely your own words'}</span>
            </div>
          )}
          <label className="approve">
            <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} /> I have reviewed this feedback and it is final.
          </label>
          <button className="primary" disabled={!approved || !edited.trim()} onClick={record}>
            Record feedback
          </button>
        </section>
      )}

      <section>
        <h4>Recorded feedback ({recorded.length})</h4>
        {recorded.map((f) => (
          <div key={f.id} className="recorded">
            <div className="small muted">
              {f.request} · {Math.round(f.aiSimilarity * 100)}% similar to AI draft · {new Date(f.createdAt).toLocaleString()}
              <button className="link" onClick={() => confirm('Delete this recorded feedback?') && p.run(api.deleteFeedback(f.id))}>
                delete
              </button>
            </div>
            <p>{f.text}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
