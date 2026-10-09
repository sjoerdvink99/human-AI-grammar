// Process 1, [tool_2 compose]: slider_choices -> voice_configs (closes the slider loop).
import { normaliseParams, dimensionForRound, clamp } from './voice/params.js';

/**
 * Fold one slider choice into its voice config. The config keeps its history so earlier rounds stay
 * available for comparison and revert.
 * @returns the updated config (mutated in place)
 */
export function composeSliderChoice(config, choice, chosenCandidate) {
  const dimension = dimensionForRound(config.round);
  if (choice.dimension !== dimension) throw new Error(`choice is for ${choice.dimension}, round expects ${dimension}`);
  config.history.push({ round: config.round, params: { ...config.params }, voice: config.voice ?? null });
  config.params = normaliseParams({ ...config.params, [dimension]: clamp(Number(choice.value)) });
  config.round += 1;
  if (chosenCandidate) config.voice = { audio: chosenCandidate.audio, sentence: chosenCandidate.sentence, plan: chosenCandidate.plan };
  config.updated_at = new Date().toISOString();
  return config;
}

/** Revert a config to the state before a given history round. */
export function revertConfig(config, round) {
  const idx = config.history.findIndex((h) => h.round === round);
  if (idx < 0) throw new Error('unknown round');
  const h = config.history[idx];
  config.history = config.history.slice(0, idx);
  config.params = { ...h.params };
  config.voice = h.voice;
  config.round = h.round;
  return config;
}
