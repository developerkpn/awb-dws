import { MobileApiError } from '../../lib/mobile-response'

export default {
  getAndroidMetadata(currentVersionCode: number) {
    const enabled = process.env.MOBILE_UPDATE_ENABLED === 'true'
    const latestVersionCode = Number(process.env.MOBILE_UPDATE_LATEST_VERSION_CODE ?? 1)
    const latestVersionName = process.env.MOBILE_UPDATE_LATEST_VERSION_NAME ?? '1.0.0'
    const forceUpdate = process.env.MOBILE_UPDATE_FORCE_UPDATE === 'true'
    const releaseNotes = process.env.MOBILE_UPDATE_RELEASE_NOTES ?? ''
    const sizeBytes = Number(process.env.MOBILE_UPDATE_SIZE_BYTES ?? 0)
    const sha256 = process.env.MOBILE_UPDATE_SHA256 ?? ''
    const apkUrl = process.env.MOBILE_UPDATE_APK_URL ?? ''

    const updateAvailable = enabled && currentVersionCode < latestVersionCode

    return {
      updateAvailable,
      latestVersionName,
      latestVersionCode,
      forceUpdate: updateAvailable && forceUpdate,
      releaseNotes,
      sizeBytes,
      sha256,
      ...(updateAvailable && apkUrl ? { apkUrl } : {}),
    }
  },

  getDownloadUrl(): string {
    const enabled = process.env.MOBILE_UPDATE_ENABLED === 'true'
    const apkUrl = process.env.MOBILE_UPDATE_APK_URL ?? ''

    if (!enabled || !apkUrl) {
      throw new MobileApiError('No Android build is currently published.', 503)
    }

    return apkUrl
  },
}
