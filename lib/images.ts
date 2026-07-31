export const MAX_EDGE = 2000
const QUALITY = 0.82

/**
 * Fit an image inside a square of `maxEdge` while preserving aspect ratio.
 * Images already within the cap are returned unchanged.
 */
export function computeTargetDimensions(
  width: number,
  height: number,
  maxEdge: number = MAX_EDGE,
): { width: number; height: number } {
  const longEdge = Math.max(width, height)
  if (longEdge <= maxEdge) return { width, height }

  const scale = maxEdge / longEdge

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/**
 * Downscale and re-encode in the browser before upload.
 * A phone photo is 4-5 MB; the storage free tier is 1 GB.
 */
export async function downscaleImage(
  file: File,
  maxEdge: number = MAX_EDGE,
): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file)
  const { width, height } = computeTargetDimensions(
    bitmap.width,
    bitmap.height,
    maxEdge,
  )

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const context = canvas.getContext('2d')
  if (!context) throw new Error('Impossible de préparer l\'image.')

  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', QUALITY),
  )

  if (!blob) throw new Error('La conversion de l\'image a échoué.')

  return { blob, width, height }
}
