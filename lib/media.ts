const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL

/**
 * Builds a public URL for a file in the `media` storage bucket.
 *
 * Throws rather than silently degrading to a URL containing the literal
 * string "undefined" when the env var is missing — that failure mode
 * surfaces as a broken image with no clue why, which is worse than a loud
 * error at request time.
 */
export function mediaUrl(path: string): string {
  if (!SUPABASE_URL) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_URL is not set — cannot build a media URL. Check .env.local.',
    )
  }

  return `${SUPABASE_URL}/storage/v1/object/public/media/${path}`
}
