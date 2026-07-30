const FALLBACK = 'article'

/**
 * Convert arbitrary French text into a URL-safe slug.
 * Accents are decomposed and stripped so "école" becomes "ecole".
 */
export function slugify(input: string): string {
  const slug = input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

  return slug || FALLBACK
}

export function withSuffix(base: string, n: number): string {
  return `${base}-${n}`
}
