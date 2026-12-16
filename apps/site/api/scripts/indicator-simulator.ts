import { createServer as createHttpServer } from 'node:http'
import { createServer, type Socket } from 'node:net'
import { createInterface } from 'node:readline'

/**
 * Scale indicator simulator: a TCP server streaming `ST,GS,+0012340kg` lines, 4 per second.
 * Type a weight (kg) and Enter: it swings (US) for 3 s, then holds (ST). An HTTP port (2nd argument) adds GET controls.
 */
const port = Number(process.argv[2] ?? 4101)
const httpPort = process.argv[3] ? Number(process.argv[3]) : null
const clients = new Set<Socket>()
let target = 0
let settledAt = 0
let silentUntil = 0

const frame = () => {
  const settling = Date.now() < settledAt
  const kg = settling ? target + Math.round((Math.random() - 0.5) * 400) : target
  const sign = kg < 0 ? '-' : '+'

  return `${settling ? 'US' : 'ST'},GS,${sign}${String(Math.abs(kg)).padStart(7, '0')}kg\r\n`
}

const setWeight = (kg: number, settleSeconds = 3) => {
  target = Math.round(kg)
  settledAt = Date.now() + settleSeconds * 1000
  console.log(`weight ${target} kg (stable in ${settleSeconds} s)`)
}

createServer((socket) => {
  clients.add(socket)
  socket.on('close', () => clients.delete(socket))
  socket.on('error', () => clients.delete(socket))
}).listen(port, () => console.log(`indicator simulator on :${port}; type a weight in kg`))

setInterval(() => {
  if (Date.now() < silentUntil) return

  const line = frame()

  for (const client of clients) client.write(line)
}, 250)

createInterface({ input: process.stdin }).on('line', (line) => {
  const kg = Number(line.trim())

  if (Number.isFinite(kg)) setWeight(kg)
})

// GET /set?kg=30000&settle=0 sets the weight; GET /pause?seconds=5 stops the output (a dropped indicator).
if (httpPort)
  createHttpServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')

    const number = (name: string, fallback: number) => {
      const value = Number(url.searchParams.get(name) ?? fallback)

      return Number.isFinite(value) ? value : fallback
    }

    if (url.pathname === '/set') setWeight(number('kg', 0), number('settle', 3))

    if (url.pathname === '/pause') {
      silentUntil = Date.now() + number('seconds', 5) * 1000
      console.log(`silent for ${number('seconds', 5)} s`)
    }

    res.setHeader('content-type', 'application/json')

    res.end(
      JSON.stringify({
        kg: target,
        stable: Date.now() >= settledAt,
        silent: Date.now() < silentUntil,
      }),
    )
  }).listen(httpPort, () =>
    console.log(`indicator simulator control on http://127.0.0.1:${httpPort}`),
  )
