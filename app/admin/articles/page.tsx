import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'

export const metadata = { title: 'Articles' }

export default async function ArticlesPage() {
  const supabase = await createServerClient()
  const { data: posts } = await supabase
    .from('posts')
    .select('id, title, status, published_at, updated_at')
    .order('updated_at', { ascending: false })

  return (
    <>
      <div className="mb-8 flex items-center justify-between">
        <h1 className="text-3xl">Articles</h1>
        <Link href="/admin/articles/nouveau"
          className="label-caps rounded-sm bg-foret px-5 py-2.5 font-semibold text-parchemin">
          Nouvel article
        </Link>
      </div>

      {!posts?.length ? (
        <p className="text-secondaire">Aucun article pour le moment.</p>
      ) : (
        <ul className="divide-y divide-foret/10">
          {posts.map((post) => (
            <li key={post.id} className="flex items-center gap-4 py-3">
              <Link href={`/admin/articles/${post.id}`} className="font-serif text-lg text-foret hover:text-sauge">
                {post.title}
              </Link>
              <span className={`label-caps ml-auto ${post.status === 'published' ? 'text-foret' : 'text-secondaire'}`}>
                {post.status === 'published' ? 'Publié' : 'Brouillon'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
