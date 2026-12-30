import { createServer, type Socket } from 'node:net'
import { createInterface } from 'node:readline'

/**
 * Scale indicator simulator: a TCP server answering each `RW` with one `ST,GS,+0012340kg` line; `--stream` sends 4 per second unasked.
 * Type a weight (kg) and Enter: it swings (US) for 3 s, then holds (ST). `0` empties the scale.
 */
const port = Number(process.argv[2] ?? 4101)
const streaming = process.argv.includes('--stream')
const clients = new Set<Socket>()
let target = 0
let settledAt = 0

const frame = () => {
  const settling = Date.now() < settledAt
  const kg = settling ? target + Math.round((Math.random() - 0.5) * 400) : target
  const sign = kg < 0 ? '-' : '+'

  return `${settling ? 'US' : 'ST'},GS,${sign}${String(Math.abs(kg)).padStart(7, '0')}kg\r\n`
}

createServer((socket) => {
  clients.add(socket)

  socket.on('data', (data) => {
    const asked = data.toString('latin1').match(/RW\r\n/g)?.length ?? 0

    if (!streaming) socket.write(frame().repeat(asked))
  })

  socket.on('close', () => clients.delete(socket))
  socket.on('error', () => clients.delete(socket))
}).listen(port, () => console.log(`indicator simulator on :${port}; type a weight in kg`))

setInterval(() => {
  if (!streaming) return

  const line = frame()

  for (const client of clients) client.write(line)
}, 250)

createInterface({ input: process.stdin }).on('line', (line) => {
  const kg = Number(line.trim())

  if (!Number.isFinite(kg)) return

  target = Math.round(kg)
  settledAt = Date.now() + 3_000
  console.log(`weight ${target} kg (stable in 3 s)`)
})
