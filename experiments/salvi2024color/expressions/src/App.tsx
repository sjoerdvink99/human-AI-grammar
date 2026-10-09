import { useCallback, useEffect, useMemo, useState } from 'react';
import { curveToColormap } from './color/colormap';
import { ColormapBar } from './components/ColormapBar';
import { EvaluateView } from './components/EvaluateView';
import { GenerateView } from './components/GenerateView';
import { PreferencesView } from './components/PreferencesView';
import { RefineView } from './components/RefineView';
import { SettingsPanel } from './components/SettingsPanel';
import { generateColorOptions } from './tools/colorOptions';
import { evaluate } from './tools/evaluate';
import { exportControlPoints } from './tools/export';
import { generateCandidates } from './tools/generate';
import { generatePrefCurve, normalizePreferences } from './tools/preferences';
import { applyPreferences, colorToPreference, curveToPreferences, rebuildFromPreferences } from './tools/refine';
import { SAMPLE_FIELDS } from './tools/sampleField';
import type {
  ColorOption,
  Colormap,
  Curve,
  ExportRequest,
  Preference,
  RgbControlPoint,
  SampleField,
  Settings,
} from './types';

type Tab = 'sketch' | 'generate' | 'refine' | 'evaluate';

const DEFAULT_SETTINGS: Settings = {
  kind: 'sequential',
  lightnessMin: 20,
  lightnessMax: 95,
  direction: 'dark-to-light',
  monotonicLightness: true,
  cvdSafe: true,
  numControlPoints: 7,
  numCandidates: 6,
  seed: 1,
};

export function App() {
  const [tab, setTab] = useState<Tab>('generate');
  // settings_1
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);

  // ---- Processes 1–2: preferences_1 / pref_curve_1 / pref_colormap_1
  const [preferences, setPreferences] = useState<Preference[]>([]);
  const [prefCurve, setPrefCurve] = useState<Curve | null>(null);
  const [prefColormap, setPrefColormap] = useState<Colormap | null>(null);

  /** tool generate (pref_curve) + tool translate (pref_colormap) */
  const runPrefTools = useCallback(
    (prefs: Preference[]) => {
      const curve = generatePrefCurve(settings, prefs);
      setPrefCurve(curve);
      setPrefColormap(curve ? curveToColormap(curve) : null);
    },
    [settings],
  );
  /** process 1: [human specify] -> preferences_1, then the tools run */
  const specifyPreferences = (prefs: Preference[]) => {
    const p = normalizePreferences(prefs);
    setPreferences(p);
    runPrefTools(p);
  };
  /** process 2: [human modify] -> preferences_2, then [tool modify] loops back to preferences_1 */
  const modifyPreferences = (prefs2: Preference[]) => {
    const prefs1 = normalizePreferences(prefs2);
    setPreferences(prefs1);
    runPrefTools(prefs1);
  };
  useEffect(() => runPrefTools(preferences), [settings]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Process 3: candidate_curves_1 / candidate_colormaps_1 -> selected_curve / selected_colormap
  const [candidateCurves, setCandidateCurves] = useState<Curve[]>([]);
  const [candidateColormaps, setCandidateColormaps] = useState<Colormap[]>([]);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const generate = (s: Settings) => {
    setBusy(true);
    setTimeout(() => {
      const curves = generateCandidates(s); // [tool generate]
      setCandidateCurves(curves);
      setCandidateColormaps(curves.map((c) => curveToColormap(c))); // [tool translate]
      setBusy(false);
    }, 10);
  };

  const [selectedCurve, setSelectedCurve] = useState<Curve | null>(null);
  const [selectedColormap, setSelectedColormap] = useState<Colormap | null>(null);
  // preferences_3 / preferences_4 (pins + control-point preferences used while refining)
  const [refinePrefs, setRefinePrefs] = useState<Preference[]>([]);

  /** process 3: [human select] a candidate */
  const selectCandidate = (i: number) => {
    setSelectedCandidateId(candidateCurves[i].id);
    setSelectedCurve(candidateCurves[i]);
    setSelectedColormap(candidateColormaps[i]);
    setRefinePrefs([]);
    setColorPosition(null);
    setColorOptions([]);
    setChosenColor(null);
    setRgbControlPoints(null);
    setTab('refine');
  };

  // ---- Process 4: color_position_1 / color_options_1 / chosen_color_1
  const [colorPosition, setColorPosition] = useState<number | null>(null);
  const [colorOptions, setColorOptions] = useState<ColorOption[]>([]);
  const [chosenColor, setChosenColor] = useState<ColorOption | null>(null);

  const commitCurve = (curve: Curve) => {
    setSelectedCurve(curve);
    setSelectedColormap(curveToColormap(curve)); // [tool translate] curve -> colormap
    setRgbControlPoints(null);
  };

  /** process 4: [human select] position -> [tool generate] colour options */
  const selectColorPosition = (t: number) => {
    if (!selectedCurve) return;
    setColorPosition(t);
    setChosenColor(null);
    setColorOptions(generateColorOptions(selectedCurve, t));
  };
  /** process 4: [human select] colour -> [tool translate] preferences_3 -> [tool modify] selected_curve_2 */
  const chooseColor = (opt: ColorOption) => {
    if (!selectedCurve || colorPosition === null) return;
    setChosenColor(opt);
    const prefs3 = colorToPreference(refinePrefs, colorPosition, opt);
    setRefinePrefs(prefs3);
    commitCurve(applyPreferences(settings, selectedCurve, prefs3));
    setColorPosition(null);
    setColorOptions([]);
  };

  /** process 5: [human modify] curve_3 -> [tool translate] preferences_4 -> [tool modify] curve_4 */
  const modifyCurve = (curve3: Curve, movedIndex: number | null) => {
    const prefs4 = curveToPreferences(curve3, refinePrefs, movedIndex);
    setRefinePrefs(prefs4);
    commitCurve(rebuildFromPreferences(settings, prefs4));
  };

  // ---- Process 6: sample_field_1 -> perceptual_metrics_1 -> previews -> export
  const [sampleField, setSampleField] = useState<SampleField>(() => SAMPLE_FIELDS['Gaussian peaks']());
  const [exportRequest, setExportRequest] = useState<ExportRequest>({
    format: 'csv',
    count: 9,
    range: '0-255',
    name: 'my_colormap',
  });
  const [rgbControlPoints, setRgbControlPoints] = useState<RgbControlPoint[] | null>(null);

  /** [tool evaluate] runs whenever the evaluation view is open */
  const metrics = useMemo(
    () =>
      tab === 'evaluate' && selectedCurve && selectedColormap
        ? evaluate(settings, selectedCurve, selectedColormap, sampleField)
        : null,
    [tab, settings, selectedCurve, selectedColormap, sampleField],
  );
  /** [human specify] export_request -> [tool translate] rgb_control_points */
  const exportColormap = () => selectedCurve && setRgbControlPoints(exportControlPoints(selectedCurve, exportRequest));

  const tabs: { id: Tab; label: string; enabled: boolean }[] = [
    { id: 'sketch', label: 'Sketch from preferences', enabled: true },
    { id: 'generate', label: '1 · Generate', enabled: true },
    { id: 'refine', label: '2 · Refine', enabled: !!selectedCurve },
    { id: 'evaluate', label: '3 · Evaluate & export', enabled: !!selectedCurve },
  ];

  return (
    <div className="app">
      <header>
        <h1>Colormap Designer</h1>
        <nav>
          {tabs.map((t) => (
            <button
              key={t.id}
              className={tab === t.id ? 'tab on' : 'tab'}
              disabled={!t.enabled}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
        {selectedColormap && (
          <div className="current" title="Current selected colormap">
            <ColormapBar colors={selectedColormap.colors} height={18} />
          </div>
        )}
      </header>
      <div className="body">
        <SettingsPanel settings={settings} onChange={setSettings} />
        <main>
          {tab === 'sketch' && (
            <PreferencesView
              preferences={preferences}
              prefCurve={prefCurve}
              prefColormap={prefColormap}
              onSpecify={specifyPreferences}
              onModify={modifyPreferences}
            />
          )}
          {tab === 'generate' && (
            <GenerateView
              candidateCurves={candidateCurves}
              candidateColormaps={candidateColormaps}
              selectedId={selectedCandidateId}
              busy={busy}
              onGenerate={() => generate(settings)}
              onRegenerate={() => {
                const s = { ...settings, seed: settings.seed + 1 };
                setSettings(s);
                generate(s);
              }}
              onSelect={selectCandidate}
            />
          )}
          {tab === 'refine' && selectedCurve && selectedColormap && (
            <RefineView
              selectedCurve={selectedCurve}
              selectedColormap={selectedColormap}
              preferences={refinePrefs}
              colorPosition={colorPosition}
              colorOptions={colorOptions}
              chosenColor={chosenColor}
              onSelectPosition={selectColorPosition}
              onChooseColor={chooseColor}
              onModifyCurve={modifyCurve}
            />
          )}
          {tab === 'evaluate' && selectedCurve && selectedColormap && (
            <EvaluateView
              selectedColormap={selectedColormap}
              sampleField={sampleField}
              onSampleField={setSampleField}
              metrics={metrics}
              exportRequest={exportRequest}
              onExportRequest={setExportRequest}
              onExport={exportColormap}
              rgbControlPoints={rgbControlPoints}
            />
          )}
        </main>
      </div>
    </div>
  );
}
