import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

// The Android app loads stage photos with a plain image request (no Bearer token), so the URL itself carries the access.
const key = randomBytes(32)
const TTL_SECONDS = 12 * 3600

const signature = (photoId: string, expires: number) =>
  createHmac('sha256', key).update(`${photoId}.${expires}`).digest('base64url')

/** Absolute, expiring URL of a stage photo's image; `baseUrl` is the scheme and host the app called. */
export function signedPhotoUrl(baseUrl: string, photoId: string, now = Date.now()): string {
  const expires = Math.floor(now / 1000) + TTL_SECONDS

  return `${baseUrl}/api/manager/photos/${photoId}/image?exp=${expires}&sig=${signature(photoId, expires)}`
}

export function isValidPhotoSignature(
  photoId: string,
  expires: number,
  sig: string,
  now = Date.now(),
): boolean {
  if (!Number.isInteger(expires) || expires * 1000 < now) return false

  const expected = Buffer.from(signature(photoId, expires))
  const given = Buffer.from(sig)

  return expected.length === given.length && timingSafeEqual(expected, given)
}

/** Only raster types are stored or served; SVG could run script on the API origin. */
export const SAFE_PHOTO_PREFIX = /^data:image\/(jpeg|jpg|png|webp);base64,/
