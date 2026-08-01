import StarterKit from '@tiptap/starter-kit'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import { mediaUrl } from '@/lib/media'

/**
 * The editor's node vocabulary. Every type here must have a matching case
 * in lib/tiptap/render.tsx, or it will save but never display.
 *
 * @tiptap/starter-kit (v3) bundles more than the renderer understands:
 * codeBlock and horizontalRule are disabled per the original plan, and on
 * top of that this project also disables the `strike`, `code` (inline) and
 * `underline` marks, none of which lib/tiptap/render.tsx has a case for.
 * Rather than add renderer support (and toolbar buttons) for marks nobody
 * asked for, they're turned off here so the editor cannot produce content
 * that saves but silently fails to display. StarterKit v3 also now bundles
 * its own `link` extension, so its `link` option is turned off and the
 * standalone, deliberately-configured Link extension below is used instead
 * — avoids two competing extensions both registering as "link".
 */
export const editorExtensions = [
  StarterKit.configure({
    heading: { levels: [2, 3, 4] },
    codeBlock: false,
    horizontalRule: false,
    strike: false,
    code: false,
    underline: false,
    link: false,
  }),
  Link.configure({ openOnClick: false, protocols: ['http', 'https'] }),
  // The stock Image extension only persists src/alt/title. width and height
  // are added as real attributes (not left to inference) so next/image can
  // reserve layout space at render time — see lib/tiptap/render.tsx's
  // `image` case, which also refuses to render a node missing either.
  Image.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        // The stored `src` is always a bucket-relative path (see
        // lib/media.ts and the module comment above) — never a URL a
        // browser can fetch directly. The stock extension renders that
        // attribute straight into the DOM `src`, so without this override
        // the in-editor preview would request e.g. "posts/<uuid>.webp"
        // relative to /admin/articles/<id> and 404 the instant an author
        // inserts a photo. renderHTML resolves it through mediaUrl() for
        // display only — the value returned here never reaches
        // editor.getJSON(), so what gets saved is still the raw path.
        // data-path round-trips the raw path back out of the DOM (rather
        // than parsing it out of the resolved `src`) so an internal
        // copy/paste of an image node can't turn its stored path into a
        // full URL, which would then fail render.tsx's path validation.
        src: {
          default: null,
          parseHTML: (element) =>
            element.getAttribute('data-path') ?? element.getAttribute('src'),
          renderHTML: (attributes) => {
            if (!attributes.src) return {}
            return { src: mediaUrl(attributes.src), 'data-path': attributes.src }
          },
        },
        width: {
          default: null,
          parseHTML: (element) => {
            const value = element.getAttribute('width')
            return value ? Number(value) : null
          },
          renderHTML: (attributes) =>
            attributes.width ? { width: attributes.width } : {},
        },
        height: {
          default: null,
          parseHTML: (element) => {
            const value = element.getAttribute('height')
            return value ? Number(value) : null
          },
          renderHTML: (attributes) =>
            attributes.height ? { height: attributes.height } : {},
        },
      }
    },
  }),
]
