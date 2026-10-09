// Representations shared across processes. Names follow design.json identifiers.

/** One row of paper_corpus_1. */
export interface Paper {
  id: number
  key: string
  title: string
  authors: string[]
  venue: string
  year: number
  doi: string
  abstract: string
  keywords: string[]
}

export type Method = 'specter' | 'glove'
export type Point = [number, number]

/** filters_1: search terms and attribute filters (instruction record). */
export interface Filters {
  text: string
  keywords: string[]
  authors: string[]
  venues: string[]
  yearMin: number | null
  yearMax: number | null
}

export const emptyFilters: Filters = { text: '', keywords: [], authors: [], venues: [], yearMin: null, yearMax: null }

/** similarity_settings_1. */
export interface SimilaritySettings {
  method: Method
  dims: 'nD' | '2D'
  k: number
}

/** similar_papers_1 + similarity_scores_1 (and abstract_matches_1 + abstract_scores_1). */
export interface ScoredPaper {
  id: number
  score: number
}

export interface SimilaritySearch {
  seeds: number[]
  settings: SimilaritySettings
  results: ScoredPaper[]
  at: Date
}

/** working_abstract_1. */
export interface WorkingAbstract {
  title: string
  abstract: string
}
