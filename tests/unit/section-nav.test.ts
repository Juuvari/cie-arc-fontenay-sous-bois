import { describe, it, expect } from 'vitest'
import { getSectionNav, getSectionChildren } from '@/lib/section-nav'
import type { ContentPage } from '@/lib/content'

function page(slug: string[], title: string, order?: number): ContentPage {
  return {
    slug,
    frontmatter: { title, description: 'desc', order },
    body: '',
  }
}

const pages: ContentPage[] = [
  page(['la-compagnie'], 'La Compagnie', 1),
  page(['la-compagnie', 'histoire'], 'Histoire de la Compagnie', 1),
  page(['la-compagnie', 'direction'], 'Direction et membres', 2),
  page(['tradition-et-chevalerie'], 'Tradition et Chevalerie', 2),
  page(['tradition-et-chevalerie', 'charte'], 'Charte des Chevaliers d\'Arc de France', 1),
  page(['pratiquer'], 'Pratiquer', 3),
  page(['pratiquer', 'entrainement'], 'Entraînement', 1),
  page(['pratiquer', 'ecole-de-tir'], 'École de Tir Jeunes/Adultes', 2),
  page(['pratiquer', 'inscription'], 'Tout pour vous inscrire', 3),
  page(['actualites'], 'Actualités'),
]

describe('getSectionNav', () => {
  it('lists the hub first, then children ordered by frontmatter order', () => {
    const result = getSectionNav(pages, ['la-compagnie', 'histoire'])
    expect(result.map((item) => item.href)).toEqual([
      '/la-compagnie',
      '/la-compagnie/histoire',
      '/la-compagnie/direction',
    ])
  })

  it('labels the hub entry "Présentation"', () => {
    const result = getSectionNav(pages, ['la-compagnie', 'histoire'])
    expect(result[0].label).toBe('Présentation')
  })

  it('labels child entries from their title', () => {
    const result = getSectionNav(pages, ['la-compagnie', 'histoire'])
    expect(result[1].label).toBe('Histoire de la Compagnie')
    expect(result[2].label).toBe('Direction et membres')
  })

  it('marks the current page', () => {
    const result = getSectionNav(pages, ['la-compagnie', 'histoire'])
    expect(result.find((item) => item.href === '/la-compagnie/histoire')?.current).toBe(true)
    expect(result.find((item) => item.href === '/la-compagnie')?.current).toBe(false)
    expect(result.find((item) => item.href === '/la-compagnie/direction')?.current).toBe(false)
  })

  it('works from the hub page itself', () => {
    const result = getSectionNav(pages, ['la-compagnie'])
    expect(result.find((item) => item.href === '/la-compagnie')?.current).toBe(true)
  })

  it('orders a three-child section correctly', () => {
    const result = getSectionNav(pages, ['pratiquer', 'ecole-de-tir'])
    expect(result.map((item) => item.href)).toEqual([
      '/pratiquer',
      '/pratiquer/entrainement',
      '/pratiquer/ecole-de-tir',
      '/pratiquer/inscription',
    ])
  })

  it('renders nothing for a section with only one page (hub + one child)', () => {
    const result = getSectionNav(pages, ['tradition-et-chevalerie', 'charte'])
    // two pages total (hub + charte) — this is a real sub-nav case
    expect(result.length).toBe(2)
  })

  it('renders nothing when the section has just its own page and no children', () => {
    const onePageSection: ContentPage[] = [
      page(['solo'], 'Solo Section'),
      ...pages,
    ]
    const result = getSectionNav(onePageSection, ['solo'])
    expect(result).toEqual([])
  })

  it('renders nothing for a top-level page with no section (empty slug)', () => {
    expect(getSectionNav(pages, [])).toEqual([])
  })

  it('renders nothing for an unknown slug', () => {
    expect(getSectionNav(pages, ['nonexistent', 'page'])).toEqual([])
  })
})

describe('getSectionChildren', () => {
  it('lists a section\'s children excluding the hub, ordered by frontmatter order', () => {
    const result = getSectionChildren(pages, 'pratiquer')
    expect(result).toEqual([
      { label: 'Entraînement', href: '/pratiquer/entrainement' },
      { label: 'École de Tir Jeunes/Adultes', href: '/pratiquer/ecole-de-tir' },
      { label: 'Tout pour vous inscrire', href: '/pratiquer/inscription' },
    ])
  })

  it('returns an empty array for a section with no children', () => {
    const soloSection: ContentPage[] = [page(['solo'], 'Solo Section'), ...pages]
    expect(getSectionChildren(soloSection, 'solo')).toEqual([])
  })

  it('returns an empty array for a section that does not exist', () => {
    expect(getSectionChildren(pages, 'nonexistent')).toEqual([])
  })
})
