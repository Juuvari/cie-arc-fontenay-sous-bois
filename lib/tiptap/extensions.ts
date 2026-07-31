import StarterKit from '@tiptap/starter-kit'
import Link from '@tiptap/extension-link'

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
]
