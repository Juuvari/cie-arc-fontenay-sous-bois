import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { cache } from 'react'
import matter from 'gray-matter'

const CONTENT_ROOT = path.join(process.cwd(), 'content', 'pages')

export type PageFrontmatter = {
  title: string
  description: string
  order?: number
  heroImage?: string
}

export type ContentPage = {
  slug: string[]
  frontmatter: PageFrontmatter
  body: string
}

/**
 * Convert a path relative to content/pages into a URL slug.
 * "la-compagnie/index.mdx" -> ["la-compagnie"]
 * "pratiquer/ecole-de-tir.mdx" -> ["pratiquer", "ecole-de-tir"]
 */
export function filePathToSlug(relativePath: string): string[] {
  const segments = relativePath
    .replace(/\\/g, '/')
    .replace(/\.mdx$/, '')
    .split('/')

  if (segments[segments.length - 1] === 'index') segments.pop()

  return segments
}

async function findMdxFiles(dir: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []

  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      files.push(...(await findMdxFiles(path.join(dir, entry.name), relative)))
    } else if (entry.name.endsWith('.mdx')) {
      files.push(relative)
    }
  }

  return files
}

/**
 * Walks content/pages and parses every file's frontmatter. Wrapped in
 * React's cache() so the many pages that each call getContentPage (which
 * re-derives from this list) share a single walk per render instead of
 * re-reading and re-parsing the whole tree on every call.
 */
export const listContentPages = cache(async (): Promise<ContentPage[]> => {
  const files = await findMdxFiles(CONTENT_ROOT)

  const pages = await Promise.all(
    files.map(async (relative) => {
      const raw = await readFile(path.join(CONTENT_ROOT, relative), 'utf8')
      const { data, content } = matter(raw)

      return {
        slug: filePathToSlug(relative),
        frontmatter: data as PageFrontmatter,
        body: content,
      }
    }),
  )

  return pages.sort(
    (a, b) => (a.frontmatter.order ?? 999) - (b.frontmatter.order ?? 999),
  )
})

export async function getContentPage(
  slug: string[],
): Promise<ContentPage | null> {
  const pages = await listContentPages()
  const target = slug.join('/')

  return pages.find((page) => page.slug.join('/') === target) ?? null
}
