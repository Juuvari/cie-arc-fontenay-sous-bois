'use client'

import type { Editor } from '@tiptap/react'
import { ImageInsertPanel } from './ImageInsertPanel'

const BUTTON = 'label-caps rounded-sm border border-foret/25 px-3 py-1.5'

export function EditorToolbar({ editor }: { editor: Editor | null }) {
  if (!editor) return null

  return (
    <div className="flex flex-col gap-2 border-b border-foret/15 p-2">
      <div className="flex flex-wrap items-start gap-2">
        <button type="button" aria-pressed={editor.isActive('bold')}
          onClick={() => editor.chain().focus().toggleBold().run()} className={BUTTON}>
          Gras
        </button>
        <button type="button" aria-pressed={editor.isActive('italic')}
          onClick={() => editor.chain().focus().toggleItalic().run()} className={BUTTON}>
          Italique
        </button>
        <button type="button" aria-pressed={editor.isActive('heading', { level: 2 })}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} className={BUTTON}>
          Titre
        </button>
        <button type="button" aria-pressed={editor.isActive('bulletList')}
          onClick={() => editor.chain().focus().toggleBulletList().run()} className={BUTTON}>
          Liste
        </button>
        <ImageInsertPanel editor={editor} />
      </div>
    </div>
  )
}
