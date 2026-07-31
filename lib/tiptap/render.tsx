import type { ReactNode } from 'react'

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
    default:
      // Unknown node types render as nothing. Adding a node type to the
      // editor requires adding it here deliberately.
      return null
  }
}

export function renderTipTap(doc: TipTapDoc): ReactNode {
  return doc.content?.map((node, index) => renderNode(node, index)) ?? null
}
