import { Router } from 'express'
import { z } from 'zod'
import service from './lane.service'
import { subscribeLane } from '../../realtime/lane-hub'

const router = Router()

const laneParam = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{1,20}$/)

/** Server-sent events for one lane's kiosk: `screen` on every phase change, `weight` with the live reading. */
router.get('/:lane/events', async (req, res) => {
  const lane = laneParam.parse(req.params.lane)

  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })

  res.flushHeaders()

  const send = (type: string, data: unknown) =>
    res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`)

  const unsubscribe = subscribeLane(lane, (event) => send(event.type, event.data))
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000)

  req.on('close', () => {
    clearInterval(ping)
    unsubscribe()
  })

  const first = await service.screenOf(lane)

  if (!res.writableEnded) send('screen', first)
})

export default router
