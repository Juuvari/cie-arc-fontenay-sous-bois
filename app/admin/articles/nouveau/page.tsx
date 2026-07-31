import { PostEditor } from '@/components/admin/PostEditor'

export const metadata = { title: 'Nouvel article' }

export default function NewPostPage() {
  return (
    <>
      <h1 className="mb-8 text-3xl">Nouvel article</h1>
      <PostEditor />
    </>
  )
}
