import { useCallback, useMemo, useState } from 'react';
import type { FrameAnnotation, Project } from '../../shared/types';
import { analyseIntervals, composeFrameAnnotations, suggestNextKeyframe } from '../../shared/tools/propagate';
import { api } from './api';

/** Shared application state for one project (video) and the tool compose steps that update it. */
export function useProjectState(initial: Project) {
  const project = initial;
  const [keyframeAnnotations, setKeyframes] = useState<FrameAnnotation[]>(initial.keyframeAnnotations);
  const [frameAnnotations, setFrameAnnotations] = useState<FrameAnnotation[]>(initial.frameAnnotationsHistory.at(-1) ?? []);
  const [version, setVersion] = useState(initial.frameAnnotationsHistory.length);
  const [vocabulary, setVocabulary] = useState<string[]>(initial.vocabulary);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Process 3, tool expand + tool evaluate: re-derived whenever keyframes change.
  const intervals = useMemo(() => analyseIntervals(project.frames, keyframeAnnotations), [project.frames, keyframeAnnotations]);
  // Process 3, tool select: next_keyframe.
  const nextKeyframe = useMemo(
    () => suggestNextKeyframe(project.frames, project.audioClips, keyframeAnnotations, intervals),
    [project, keyframeAnnotations, intervals],
  );
  const predictedByFrame = useMemo(() => {
    const m = new Map<number, FrameAnnotation>();
    for (const iv of intervals) if (iv.consistency === 'inconsistent') for (const p of iv.predicted) m.set(p.frameIndex, p);
    return m;
  }, [intervals]);
  const annotationByFrame = useMemo(() => new Map(frameAnnotations.map((a) => [a.frameIndex, a])), [frameAnnotations]);

  const persist = useCallback(
    async (body: { keyframeAnnotations?: FrameAnnotation[]; frameAnnotations?: FrameAnnotation[]; vocabulary?: string[] }) => {
      setSaving(true);
      setError(null);
      try {
        const r = await api.saveAnnotations(project.video.id, body);
        setVersion(r.versions);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setSaving(false);
      }
    },
    [project.video.id],
  );

  /** Processes 1/2 tool compose (+ process 3 tool expand: interpolation of consistent intervals). */
  const saveKeyframe = useCallback(
    async (ann: FrameAnnotation) => {
      const ks = [...keyframeAnnotations.filter((k) => k.frameIndex !== ann.frameIndex), ann].sort((a, b) => a.frameIndex - b.frameIndex);
      const fa = composeFrameAnnotations(ks, frameAnnotations.filter((f) => f.frameIndex !== ann.frameIndex), analyseIntervals(project.frames, ks));
      const vocab = vocabulary.includes(ann.sound) || ann.sound === 'silence' ? undefined : [...vocabulary, ann.sound];
      setKeyframes(ks);
      setFrameAnnotations(fa);
      if (vocab) setVocabulary(vocab);
      await persist({ keyframeAnnotations: ks, frameAnnotations: fa, vocabulary: vocab });
    },
    [keyframeAnnotations, frameAnnotations, vocabulary, project.frames, persist],
  );

  const deleteKeyframe = useCallback(
    async (frameIndex: number) => {
      const ks = keyframeAnnotations.filter((k) => k.frameIndex !== frameIndex);
      const fa = composeFrameAnnotations(ks, frameAnnotations, analyseIntervals(project.frames, ks));
      setKeyframes(ks);
      setFrameAnnotations(fa);
      await persist({ keyframeAnnotations: ks, frameAnnotations: fa });
    },
    [keyframeAnnotations, frameAnnotations, project.frames, persist],
  );

  /** Process 4 tool compose: add a confirmed next-frame annotation to frame_annotations. */
  const commitNextFrame = useCallback(
    async (ann: FrameAnnotation) => {
      const fa = [...frameAnnotations.filter((f) => f.frameIndex !== ann.frameIndex), { ...ann, confirmed: true }].sort(
        (a, b) => a.frameIndex - b.frameIndex,
      );
      setFrameAnnotations(fa);
      await persist({ frameAnnotations: fa });
    },
    [frameAnnotations, persist],
  );

  /** Processes 5/6 human modify: frame_annotations_1 -> frame_annotations_2 (a new saved version). */
  const modifyFrameAnnotation = useCallback(
    async (frameIndex: number, ann: FrameAnnotation | null) => {
      const rest = frameAnnotations.filter((f) => f.frameIndex !== frameIndex);
      const fa = ann ? [...rest, { ...ann, frameIndex, source: 'edited' as const, confirmed: true }].sort((a, b) => a.frameIndex - b.frameIndex) : rest;
      const vocab = ann && !vocabulary.includes(ann.sound) && ann.sound !== 'silence' ? [...vocabulary, ann.sound] : undefined;
      if (vocab) setVocabulary(vocab);
      setFrameAnnotations(fa);
      await persist({ frameAnnotations: fa, vocabulary: vocab });
    },
    [frameAnnotations, vocabulary, persist],
  );

  const undo = useCallback(async () => {
    const prev = await api.undo(project.video.id);
    setFrameAnnotations(prev ?? []);
    setVersion((v) => Math.max(1, v - 1));
  }, [project.video.id]);

  return {
    project, keyframeAnnotations, frameAnnotations, annotationByFrame, vocabulary, version, saving, error,
    intervals, nextKeyframe, predictedByFrame,
    saveKeyframe, deleteKeyframe, commitNextFrame, modifyFrameAnnotation, undo,
  };
}
export type ProjectState = ReturnType<typeof useProjectState>;
