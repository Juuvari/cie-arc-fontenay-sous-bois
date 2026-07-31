import { slugify, withSuffix } from '@/lib/slug'

/**
 * Produce a slug that does not collide with `taken`.
 * The database also enforces uniqueness; this exists so the editor can
 * suggest a working slug rather than surfacing a constraint violation.
 */
export function uniqueSlug(title: string, taken: string[]): string {
  const base = slugify(title)
  if (!taken.includes(base)) return base

  let n = 2
  while (taken.includes(withSuffix(base, n))) n += 1

  return withSuffix(base, n)
}
