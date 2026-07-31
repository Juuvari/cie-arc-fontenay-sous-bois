import { describe, it, expect } from 'vitest'
import { filePathToSlug } from '@/lib/content'

describe('filePathToSlug', () => {
  it('maps index.mdx to its parent directory', () => {
    expect(filePathToSlug('la-compagnie/index.mdx')).toEqual(['la-compagnie'])
  })

  it('maps a named file to a nested slug', () => {
    expect(filePathToSlug('pratiquer/ecole-de-tir.mdx')).toEqual([
      'pratiquer',
      'ecole-de-tir',
    ])
  })

  it('handles files nested two levels deep', () => {
    expect(filePathToSlug('la-compagnie/histoire/origines.mdx')).toEqual([
      'la-compagnie',
      'histoire',
      'origines',
    ])
  })

  it('normalises Windows-style separators', () => {
    expect(filePathToSlug('pratiquer\\inscription.mdx')).toEqual([
      'pratiquer',
      'inscription',
    ])
  })

  it('maps a top-level index.mdx to an empty slug', () => {
    expect(filePathToSlug('index.mdx')).toEqual([])
  })
})
