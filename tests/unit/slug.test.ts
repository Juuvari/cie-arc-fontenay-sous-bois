import { describe, it, expect } from 'vitest'
import { slugify, withSuffix } from '@/lib/slug'

describe('slugify', () => {
  it('lowercases and hyphenates', () => {
    expect(slugify('Championnat Départemental')).toBe('championnat-departemental')
  })

  it('strips French accents', () => {
    expect(slugify('Reprise de l\'école de tir')).toBe('reprise-de-l-ecole-de-tir')
  })

  it('collapses runs of separators', () => {
    expect(slugify('Bouquet   provincial !!! 2026')).toBe('bouquet-provincial-2026')
  })

  it('trims leading and trailing hyphens', () => {
    expect(slugify('  — Tir du roi —  ')).toBe('tir-du-roi')
  })

  it('returns a fallback for input with no usable characters', () => {
    expect(slugify('!!!')).toBe('article')
  })
})

describe('withSuffix', () => {
  it('appends a numeric suffix', () => {
    expect(withSuffix('tir-du-roi', 2)).toBe('tir-du-roi-2')
  })
})
