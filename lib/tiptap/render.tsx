import type { ReactNode } from 'react'
import Image from 'next/image'
import { mediaUrl } from '@/lib/media'

export type TipTapMark = {
  type: string
  attrs?: Record<string, unknown>
}

export type TipTapNode = {
  type: string
  attrs?: Record<string, unknown>
  content?: TipTapNode[]
  text?: string
  marks?: TipTapMark[]
}

export type TipTapDoc = { type: 'doc'; content?: TipTapNode[] }

function applyMarks(text: string, marks: TipTapMark[] | undefined, key: number): ReactNode {
  if (!marks?.length) return text

  return marks.reduce<ReactNode>((acc, mark) => {
    switch (mark.type) {
      case 'bold':
        return <strong key={key}>{acc}</strong>
      case 'italic':
        return <em key={key}>{acc}</em>
      case 'link': {
        const href = String(mark.attrs?.href ?? '')
        // Only http(s) links render. This blocks javascript: and data: URLs.
        if (!/^https?:\/\//i.test(href)) return acc
        return (
          <a key={key} href={href} rel="noopener noreferrer" target="_blank">
            {acc}
          </a>
        )
      }
      default:
        return acc
    }
  }, text)
}

// The image node stores a storage path (e.g. "posts/<uuid>.webp" or the
// gallery's "gallery/<album-id>/<uuid>.webp"), never a full URL — see
// lib/media.ts and the extensions.ts comment for why. This is also the
// renderer's security boundary for that node type.
//
// This is an allowlist, not a blocklist: every "/"-separated segment must be
// non-empty and match SEGMENT (letters, digits, ".", "_", "-" only), and no
// segment may be exactly "." or "..". A previous blocklist version (reject
// leading "/", reject ":", reject ".." segments) had a real bypass — it
// compared segments to ".." literally, so `posts/%2e%2e/x.webp` (percent-
// encoded) and `posts\..\..\secret.webp` (backslashes, which browsers
// normalise to "/" when resolving a URL but which `.split('/')` does not
// see as separators) both slipped through. Restricting the character set
// instead of enumerating bad shapes closes that class of bug outright: "%"
// and "\" are simply not in SEGMENT, so any encoded or backslash-based
// traversal attempt fails to match rather than needing to be individually
// anticipated. It also rejects a leading "/" and a protocol-relative "//"
// for the same reason — either produces an empty segment, which SEGMENT
// (require length >= 1) refuses — and rejects any "scheme:" prefix, since
// ":" is outside the allowed character set.
//
// Anything that fails renders nothing, the same as an unknown node type,
// rather than emitting a broken or attacker-controlled <img>.
const SEGMENT = /^[a-zA-Z0-9._-]+$/

function isValidMediaPath(path: string): boolean {
  if (!path) return false
  const segments = path.split('/')
  if (segments.length < 2) return false // at least "<prefix>/<file>"
  return segments.every(
    (segment) => segment !== '.' && segment !== '..' && SEGMENT.test(segment),
  )
}

function renderNode(node: TipTapNode, key: number): ReactNode {
  const children = node.content?.map((child, index) => renderNode(child, index))

  switch (node.type) {
    case 'text':
      return applyMarks(node.text ?? '', node.marks, key)
    case 'paragraph':
      return <p key={key}>{children}</p>
    case 'heading': {
      const level = Number(node.attrs?.level ?? 2)
      const Tag = (['h2', 'h2', 'h3', 'h4'][level - 1] ?? 'h2') as 'h2' | 'h3' | 'h4'
      return <Tag key={key}>{children}</Tag>
    }
    case 'bulletList':
      return <ul key={key}>{children}</ul>
    case 'orderedList':
      return <ol key={key}>{children}</ol>
    case 'listItem':
      return <li key={key}>{children}</li>
    case 'blockquote':
      return <blockquote key={key}>{children}</blockquote>
    case 'hardBreak':
      return <br key={key} />
    case 'image': {
      const src = String(node.attrs?.src ?? '')
      if (!isValidMediaPath(src)) return null

      const alt = String(node.attrs?.alt ?? '')
      const width = Number(node.attrs?.width ?? 0)
      const height = Number(node.attrs?.height ?? 0)
      if (!width || !height) return null

      return (
        <Image
          key={key}
          src={mediaUrl(src)}
          alt={alt}
          width={width}
          height={height}
          className="w-full rounded-sm object-cover"
        />
      )
    }
    default:
      // Unknown node types render as nothing. Adding a node type to the
      // editor requires adding it here deliberately.
      return null
  }
}

export function renderTipTap(doc: TipTapDoc): ReactNode {
  return doc.content?.map((node, index) => renderNode(node, index)) ?? null
}
