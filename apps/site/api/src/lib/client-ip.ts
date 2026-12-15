import type { Request } from 'express'

/** The caller's IPv4 address as stored in `mst_controller` (no IPv6-mapped prefix). */
export const clientIp = (req: Request) =>
  (req.ip ?? req.socket.remoteAddress ?? '').replace(/^::ffff:/, '')
