import { describe, it, expect } from 'vitest'
import { uniqueSlug } from '@/lib/admin/posts'

describe('uniqueSlug', () => {
  it('returns the plain slug when nothing collides', () => {
    expect(uniqueSlug('Tir du roi', [])).toBe('tir-du-roi')
  })

  it('appends -2 on the first collision', () => {
    expect(uniqueSlug('Tir du roi', ['tir-du-roi'])).toBe('tir-du-roi-2')
  })

  it('skips to the first free suffix', () => {
    expect(uniqueSlug('Tir du roi', ['tir-du-roi', 'tir-du-roi-2'])).toBe('tir-du-roi-3')
  })

  it('ignores unrelated slugs', () => {
    expect(uniqueSlug('Tir du roi', ['bouquet-provincial'])).toBe('tir-du-roi')
  })

  it('handles a title that slugifies to the fallback', () => {
    expect(uniqueSlug('!!!', ['article'])).toBe('article-2')
  })
})
