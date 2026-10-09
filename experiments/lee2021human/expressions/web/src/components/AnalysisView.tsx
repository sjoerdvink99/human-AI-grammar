// (analysis_view: artifact visual) — rendered from the view model produced by [tool_4 translate].
// Hosts process 3 ([human assign] → therapist_assessment) and process 4
// ([human select] → selected_feature, [human specify] → feature_feedback, then the tool loop).
import { useState } from "react";
import { api, Assessment, Feature, FeatureFeedback, PatientSession } from "../api.ts";
import VideoPanel from "./VideoPanel.tsx";
import PredictionPanel from "./PredictionPanel.tsx";
import TherapistAssessmentForm from "./TherapistAssessmentForm.tsx";
import FeatureChart from "./FeatureChart.tsx";
import FeedbackForm from "./FeedbackForm.tsx";
import RulesCode from "./RulesCode.tsx";
import RoundHistory from "./RoundHistory.tsx";

export default function AnalysisView({
  session,
  assessment,
  currentRulesVersion,
  onChange,
  onVideo,
}: {
  session: PatientSession;
  assessment: Assessment;
  currentRulesVersion: number;
  onChange: (a: Assessment) => Promise<void>;
  onVideo: (form: FormData) => Promise<void>;
}) {
  const view = assessment.analysis_view;
  const [selected_feature, setSelectedFeature] = useState<Feature | null>(null); // (selected_feature: selection categorical)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = view.rounds[view.rounds.length - 1];
  const previous = view.rounds.length > 1 ? view.rounds[view.rounds.length - 2] : null;
  const stale = latest.rulesVersion !== currentRulesVersion;

  const submitFeedback = async (fb: FeatureFeedback) => {
    setBusy(true);
    setError(null);
    try {
      await onChange(await api.feedback(session.id, fb));
      setSelectedFeature(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="analysis">
      {stale && (
        <div className="notice">
          The rules have changed to v{currentRulesVersion} since this analysis (v{latest.rulesVersion}). Re-assess, or give feedback here, to apply the current rules.
        </div>
      )}
      <div className="grid-2">
        <div className="card">
          <h3>
            Exercise video <span className="tag">exercise_video</span>
          </h3>
          <VideoPanel session={session} video={view.exercise_video} onUpload={onVideo} />
        </div>
        <div className="card">
          <h3>
            Quality assessment <span className="tag">quality_predictions · hybrid_scores · ml_scores · rule_scores</span>
          </h3>
          <PredictionPanel
            round={latest}
            previous={previous}
            ml={view.ml_scores}
            alpha={view.alpha}
            therapist={assessment.therapist_assessment}
            rationale={assessment.modelRationale}
          />
          <TherapistAssessmentForm
            key={assessment.therapist_assessment?.savedAt ?? "new"}
            initial={assessment.therapist_assessment}
            predictions={latest.quality_predictions}
            onSave={async (body) => {
              const t = await api.therapistAssessment(session.id, body);
              await onChange({ ...assessment, therapist_assessment: t });
            }}
          />
        </div>
      </div>

      <div className="grid-2 wide-left">
        <div className="card">
          <h3>
            Features: affected vs unaffected arm <span className="tag">affected_features · unaffected_features · salient_features</span>
          </h3>
          <p className="muted small">★ = salient for this patient (selected by the model). Dashed lines are rule thresholds. Click a feature to give feedback on it.</p>
          <FeatureChart view={view} round={latest} selected={selected_feature} onSelect={setSelectedFeature} />
        </div>
        <div className="card sticky">
          <h3>
            Feature feedback <span className="tag">feature_feedback</span>
          </h3>
          {selected_feature ? (
            <FeedbackForm
              key={`${selected_feature}-${view.rules.version}`}
              feature={selected_feature}
              view={view}
              busy={busy}
              onCancel={() => setSelectedFeature(null)}
              onSubmit={submitFeedback}
            />
          ) : (
            <p className="muted">Select a feature in the chart to say whether it matters for a dimension, or to change the threshold or importance of the rules that use it.</p>
          )}
          {error && <div className="error">{error}</div>}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3>
            Assessment rules v{view.rules.version} <span className="tag">assessment_rules · formal</span>
          </h3>
          <p className="muted small">{view.rules.note}</p>
          <RulesCode text={view.rules.text} degrees={new Map(latest.rule_scores.firings.map((f) => [f.name, f.degree]))} />
        </div>
        <div className="card">
          <h3>Rounds</h3>
          <RoundHistory rounds={view.rounds} />
        </div>
      </div>
    </div>
  );
}
