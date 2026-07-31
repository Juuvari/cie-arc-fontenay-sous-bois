'use client'

import { useActionState, useState } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import { editorExtensions } from '@/lib/tiptap/extensions'
import { EditorToolbar } from './EditorToolbar'
import { MediaUploader } from './MediaUploader'
import { savePost } from '@/app/admin/articles/actions'
import type { TipTapDoc } from '@/lib/tiptap/render'

export type PostFormValues = {
  id?: string
  title: string
  excerpt: string
  slug: string
  content: TipTapDoc
  status: 'draft' | 'published'
  coverImagePath?: string | null
}

const EMPTY_DOC: TipTapDoc = { type: 'doc', content: [] }

type FormState = { error?: string; saved?: boolean }

export function PostEditor({ initial }: { initial?: PostFormValues }) {
  const [status, setStatus] = useState<'draft' | 'published'>(
    initial?.status ?? 'draft',
  )
  const [coverPath, setCoverPath] = useState<string | null>(
    initial?.coverImagePath ?? null,
  )

  const editor = useEditor({
    extensions: editorExtensions,
    content: initial?.content ?? EMPTY_DOC,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        'aria-label': 'Contenu',
        'aria-multiline': 'true',
        role: 'textbox',
        class: 'prose-club min-h-64 p-4 focus:outline-none',
      },
    },
  })

  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => {
      formData.set('content', JSON.stringify(editor?.getJSON() ?? EMPTY_DOC))
      const result = await savePost(formData)
      return result ?? { saved: true }
    },
    {},
  )

  return (
    <form action={formAction} className="flex flex-col gap-5">
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}

      <label className="flex flex-col gap-1">
        <span className="label-caps text-foret">Titre</span>
        <input name="title" required defaultValue={initial?.title}
          className="rounded-sm border border-foret/25 px-3 py-2 text-lg" />
      </label>

      <div className="flex flex-col gap-1">
        <label className="label-caps text-foret" htmlFor="excerpt">
          Chapô
        </label>
        <textarea id="excerpt" name="excerpt" required rows={2} defaultValue={initial?.excerpt}
          aria-describedby="excerpt-help"
          className="rounded-sm border border-foret/25 px-3 py-2" />
        <span id="excerpt-help" className="text-xs text-secondaire">
          Résumé affiché sur les cartes et dans les résultats de recherche.
        </span>
      </div>

      <div>
        <span className="label-caps mb-1 block text-foret">Contenu</span>
        <div className="rounded-sm border border-foret/25 bg-parchemin-2">
          <EditorToolbar editor={editor} />
          <EditorContent editor={editor} />
        </div>
      </div>

      <MediaUploader
        label="Image de couverture"
        prefix="posts"
        onUploaded={(uploads) => setCoverPath(uploads[0]?.path ?? null)}
      />
      <input type="hidden" name="coverImagePath" value={coverPath ?? ''} />

      <fieldset className="flex gap-6">
        <legend className="label-caps mb-2 text-foret">Statut</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="status" value="draft"
            checked={status === 'draft'} onChange={() => setStatus('draft')} />
          <span>Brouillon</span>
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="status" value="published"
            checked={status === 'published'} onChange={() => setStatus('published')} />
          <span>Publié</span>
        </label>
      </fieldset>

      {state.error && <p role="alert" className="text-sm text-alerte">{state.error}</p>}
      {state.saved && <p role="status" className="text-sm text-foret">Article enregistré.</p>}

      <button type="submit" disabled={pending}
        className="label-caps self-start rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin disabled:opacity-60">
        {pending ? 'Enregistrement…' : 'Enregistrer'}
      </button>
    </form>
  )
}
