// One colour per meaning across every status badge: grey not started, amber waiting or needs a
// look, green done, red stopped (cancelled, rejected, expired, failed).
export const STATUS_TONE = {
  idle: 'default',
  waiting: 'warning',
  done: 'active',
  stopped: 'danger',
} as const
