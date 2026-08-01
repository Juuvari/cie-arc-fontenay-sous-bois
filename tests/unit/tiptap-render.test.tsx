import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { renderTipTap, type TipTapDoc } from '@/lib/tiptap/render'

function render(doc: TipTapDoc): string {
  return renderToStaticMarkup(<>{renderTipTap(doc)}</>)
}

describe('renderTipTap', () => {
  it('renders a paragraph', () => {
    const html = render({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Bonjour' }] },
      ],
    })
    expect(html).toBe('<p>Bonjour</p>')
  })

  it('renders headings at the requested level', () => {
    const html = render({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Le tir du roi' }],
        },
      ],
    })
    expect(html).toBe('<h2>Le tir du roi</h2>')
  })

  it('clamps level 1 to h2, so the editor can never emit a second h1', () => {
    const html = render({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'Titre usurpé' }],
        },
      ],
    })
    expect(html).toBe('<h2>Titre usurpé</h2>')
  })

  it('clamps an out-of-range level to h2', () => {
    const html = render({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 7 },
          content: [{ type: 'text', text: 'Niveau invalide' }],
        },
      ],
    })
    expect(html).toBe('<h2>Niveau invalide</h2>')
  })

  it('applies bold and italic marks', () => {
    const html = render({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'gras', marks: [{ type: 'bold' }] },
            { type: 'text', text: 'ital', marks: [{ type: 'italic' }] },
          ],
        },
      ],
    })
    expect(html).toBe('<p><strong>gras</strong><em>ital</em></p>')
  })

  it('renders bullet lists', () => {
    const html = render({
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Un' }] },
              ],
            },
          ],
        },
      ],
    })
    expect(html).toBe('<ul><li><p>Un</p></li></ul>')
  })

  it('renders links with safe rel attributes', () => {
    const html = render({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'FFTA',
              marks: [{ type: 'link', attrs: { href: 'https://ffta.fr' } }],
            },
          ],
        },
      ],
    })
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain('href="https://ffta.fr"')
  })

  it('ignores unknown node types instead of rendering them', () => {
    const html = render({
      type: 'doc',
      content: [
        { type: 'scriptNode', content: [{ type: 'text', text: 'danger' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'sûr' }] },
      ],
    })
    expect(html).toBe('<p>sûr</p>')
  })

  it('renders an empty document as nothing', () => {
    expect(render({ type: 'doc' })).toBe('')
  })

  it('renders a valid image node with its alt, width and height', () => {
    const html = render({
      type: 'doc',
      content: [
        {
          type: 'image',
          attrs: {
            src: 'posts/abcd1234.webp',
            alt: 'Archer visant la cible',
            width: 800,
            height: 600,
          },
        },
      ],
    })
    expect(html).toContain('alt="Archer visant la cible"')
    expect(html).toContain('width="800"')
    expect(html).toContain('height="600"')
  })

  it('renders nothing for an image node whose path is an absolute URL', () => {
    const html = render({
      type: 'doc',
      content: [
        {
          type: 'image',
          attrs: {
            src: 'https://evil.example.com/posts/abcd1234.webp',
            alt: 'Archer visant la cible',
            width: 800,
            height: 600,
          },
        },
      ],
    })
    expect(html).toBe('')
  })

  it('renders nothing for an image node whose path contains a .. traversal', () => {
    const html = render({
      type: 'doc',
      content: [
        {
          type: 'image',
          attrs: {
            src: 'posts/../../etc/passwd',
            alt: 'Archer visant la cible',
            width: 800,
            height: 600,
          },
        },
      ],
    })
    expect(html).toBe('')
  })

  it('renders nothing for an image node whose path is protocol-relative', () => {
    const html = render({
      type: 'doc',
      content: [
        {
          type: 'image',
          attrs: {
            src: '//evil.example.com/posts/abcd1234.webp',
            alt: 'Archer visant la cible',
            width: 800,
            height: 600,
          },
        },
      ],
    })
    expect(html).toBe('')
  })

  it('renders nothing for an image node whose path percent-encodes a .. traversal', () => {
    const html = render({
      type: 'doc',
      content: [
        {
          type: 'image',
          attrs: {
            src: 'posts/%2e%2e/x.webp',
            alt: 'Archer visant la cible',
            width: 800,
            height: 600,
          },
        },
      ],
    })
    expect(html).toBe('')
  })

  it('renders nothing for an image node whose path uses backslashes to traverse', () => {
    const html = render({
      type: 'doc',
      content: [
        {
          type: 'image',
          attrs: {
            src: 'posts\\..\\..\\secret.webp',
            alt: 'Archer visant la cible',
            width: 800,
            height: 600,
          },
        },
      ],
    })
    expect(html).toBe('')
  })

  it('renders a gallery-style nested path (bucket prefix with an extra id segment)', () => {
    const html = render({
      type: 'doc',
      content: [
        {
          type: 'image',
          attrs: {
            src: 'gallery/1b6f5b3e-2222-4a11-9a1a-abcdefabcdef/x.webp',
            alt: 'Photo de galerie',
            width: 800,
            height: 600,
          },
        },
      ],
    })
    expect(html).toContain('alt="Photo de galerie"')
  })
})
