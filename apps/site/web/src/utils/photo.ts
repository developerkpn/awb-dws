import { t } from '@awb/i18n'

// Browsers only open the camera on HTTPS or localhost.
export const canOpenCamera = () => window.isSecureContext && !!navigator.mediaDevices?.getUserMedia

const MAX_SIDE = 960

/** Scales the frame to at most 960 px on its longest side and encodes it as JPEG. */
export function toJpeg(source: CanvasImageSource, width: number, height: number) {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  const canvas = document.createElement('canvas')

  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height)

  return canvas.toDataURL('image/jpeg', 0.82)
}

export function cameraErrorMessage(error: unknown) {
  const name = error instanceof DOMException ? error.name : ''

  if (name === 'NotAllowedError') return t('common.camera_access_is_blocked_allow')

  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return t('common.no_camera_was_found_connect')

  if (name === 'NotReadableError') return t('common.the_camera_is_in_use')

  return t('common.the_camera_could_not_be')
}
