import { describe, expect, it } from 'vitest'
import { countBy, pointsInPolygon, selectVisible } from './filter'
import { emptyFilters, type Paper } from './types'

const p = (id: number, over: Partial<Paper> = {}): Paper => ({
  id, key: `k${id}`, title: `Paper ${id}`, authors: ['A'], venue: 'V1', year: 2020, doi: '', abstract: 'graph layout', keywords: ['graphs'], ...over,
})
const papers = [p(0), p(1, { year: 2022, venue: 'V2', keywords: ['color'], abstract: 'perception' }), p(2, { authors: ['A', 'B'] })]

describe('selectVisible', () => {
  it('passes everything with empty filters', () => expect(selectVisible(papers, emptyFilters).size).toBe(3))
  it('filters by text, venue, year, keyword, author', () => {
    expect([...selectVisible(papers, { ...emptyFilters, text: 'percep' })]).toEqual([1])
    expect([...selectVisible(papers, { ...emptyFilters, venues: ['V1'] })]).toEqual([0, 2])
    expect([...selectVisible(papers, { ...emptyFilters, yearMin: 2021 })]).toEqual([1])
    expect([...selectVisible(papers, { ...emptyFilters, keywords: ['graphs'], authors: ['B'] })]).toEqual([2])
  })
})

describe('countBy', () => {
  it('counts within the visible set', () => {
    expect(countBy(papers, new Set([0, 1]), (x) => [x.venue])).toEqual([['V1', 1], ['V2', 1]])
  })
})

describe('pointsInPolygon', () => {
  it('finds points inside a lasso', () => {
    const pts: [number, number][] = [[0.5, 0.5], [2, 2], [0.1, 0.9]]
    expect(pointsInPolygon(pts, [[0, 0], [1, 0], [1, 1], [0, 1]])).toEqual([0, 2])
  })
})
