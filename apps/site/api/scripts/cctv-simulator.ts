import { createServer } from 'node:http'

/**
 * CCTV streamer simulator: answers /health, /stream/<side>.mjpg and /shutdown like cctv/cctvtes.py.
 * Set what the cameras see with GET /set?people=1&jerrycans=0&trucks=1&offline=0 (both sides).
 */
const port = Number(process.argv[2] ?? 8765)
const sides = ['side_a', 'side_b']

const scene = {
  people: 0,
  jerrycans: 0,
  trucks: 1,
  offline: false,
}

const log: Record<string, { timestamp: string; person_count: number; jerrycan_count: number }[]> =
  {}

// A 1x1 grey JPEG, so a browser or the app shows a frame.
const FRAME = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  'base64',
)

const BOX = {
  x: 100,
  y: 80,
  w: 400,
  h: 300,
}

const record = () => {
  const timestamp = new Date().toISOString()

  for (const side of sides) {
    const entries = (log[side] ??= [])

    entries.push({
      timestamp,
      person_count: scene.people,
      jerrycan_count: scene.jerrycans,
    })

    entries.splice(0, Math.max(0, entries.length - 120))
  }
}

setInterval(record, 1000)

const health = () => ({
  ready: true,
  cameras: Object.fromEntries(
    sides.map((side) => [
      side,
      {
        ready: !scene.offline,
        stream_healthy: !scene.offline,
        frame_age_seconds: scene.offline ? 60 : 0.2,
        people_count: scene.people,
        chair_count: scene.trucks,
        truck_bbox: scene.trucks ? BOX : null,
        jerrycan_count: scene.jerrycans,
        detection_log: log[side] ?? [],
        error: scene.offline ? 'simulated offline' : null,
      },
    ]),
  ),
})

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`)

  if (url.pathname === '/health') {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(health()))

    return
  }

  if (url.pathname === '/set') {
    const number = (key: string, fallback: number) => {
      const value = url.searchParams.get(key)

      return value === null ? fallback : Number(value)
    }

    scene.people = number('people', scene.people)
    scene.jerrycans = number('jerrycans', scene.jerrycans)
    scene.trucks = number('trucks', scene.trucks)
    scene.offline = number('offline', scene.offline ? 1 : 0) === 1
    record()
    console.log('[cctv-sim] scene', scene)
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(scene))

    return
  }

  if (url.pathname === '/shutdown') {
    // Stays up: the simulator plays an always-on streamer.
    res.end('ok')

    return
  }

  if (/^\/stream\/[a-z_]+\.mjpg$/.test(url.pathname)) {
    res.writeHead(200, { 'content-type': 'multipart/x-mixed-replace; boundary=frame' })

    const timer = setInterval(() => {
      res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${FRAME.length}\r\n\r\n`)
      res.write(FRAME)
      res.write('\r\n')
    }, 500)

    req.on('close', () => clearInterval(timer))

    return
  }

  res.statusCode = 404
  res.end()
})

server.listen(port, () =>
  console.log(`cctv simulator on :${port}; GET /set?people=1 puts a person in the perimeter`),
)
