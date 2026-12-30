import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { indicatorSchema } from '../src/config/indicators'
import {
  clearReadings,
  currentReading,
  noteFrame,
  startIndicators,
} from '../src/devices/indicator/indicator.registry'

let server: Server | undefined

let stop = () => {}

const sockets = new Set<Socket>()

/** A fake indicator; `onAsk` handles what the API sends. */
async function indicator(mode: 'ask' | 'listen', onAsk: (socket: Socket, text: string) => void) {
  const state = {
    received: '',
    connections: 0,
    closed: 0,
  }

  server = createServer((socket) => {
    state.connections += 1
    sockets.add(socket)
    socket.on('error', () => undefined)
    socket.on('close', () => (state.closed += 1))

    socket.on('data', (data) => {
      state.received += data.toString('latin1')
      onAsk(socket, data.toString('latin1'))
    })
  })

  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve))

  const { port } = server.address() as AddressInfo

  stop = startIndicators([
    {
      lane: 'WB1',
      host: '127.0.0.1',
      port,
      mode,
    },
  ])

  return state
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

afterEach(async () => {
  stop()
  for (const socket of sockets) socket.destroy()
  sockets.clear()
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(null)))
  server = undefined
  clearReadings()
})

describe('indicator connection', () => {
  it('asks by default and refuses an unknown mode', () => {
    const lane = {
      lane: 'wb1',
      host: 'x',
      port: 40,
    }

    expect(indicatorSchema.parse(lane).mode).toBe('ask')

    expect(
      indicatorSchema.safeParse({
        ...lane,
        mode: 'zero',
      }).success,
    ).toBe(false)
  })

  it('asks with RW again and again over one connection and sends nothing else', async () => {
    const state = await indicator('ask', (socket) => socket.write('ST,GS,+0010390kg\r\n'))

    await vi.waitFor(() => expect(currentReading('WB1')?.kg).toBe(10390), 3000)
    await vi.waitFor(() => expect(state.received.length).toBeGreaterThanOrEqual(12), 3000)

    expect(state.received).toMatch(/^(RW\r\n)+$/)
    expect(state.connections).toBe(1)
  })

  it('waits for the answer before asking again', async () => {
    const state = await indicator('ask', () => undefined)

    await vi.waitFor(() => expect(state.received).toBe('RW\r\n'), 2000)
    await wait(600)
    expect(state.received).toBe('RW\r\n')
    await vi.waitFor(() => expect(state.received).toBe('RW\r\nRW\r\n'), 2000)
  })

  it('listen mode reads a streaming indicator without sending anything', async () => {
    const state = await indicator('listen', () => undefined)

    await vi.waitFor(() => expect(state.connections).toBe(1), 2000)
    for (const socket of sockets) socket.write('ST,GS,+0012340kg\r\n')
    await vi.waitFor(() => expect(currentReading('WB1')?.kg).toBe(12340), 2000)
    await wait(600)

    expect(state.received).toBe('')
  })

  it('makes the same weight settle again after a gap', () => {
    const frame = {
      kg: 6860,
      flag: 'stable' as const,
    }

    const at = (ms: number) => noteFrame('WB1', frame, ms).stable

    expect([at(0), at(1000), at(2000)]).toEqual([false, false, true])
    expect([at(55_000), at(55_250), at(56_000), at(57_000)]).toEqual([false, false, false, true])
  })

  it('reconnects as fast after every drop and logs each change once', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const state = await indicator('ask', (socket) => socket.write('ST,GS,+0010390kg\r\n'))
    const lines = () => log.mock.calls.map(([line]) => String(line).split(' ')[2])

    for (const round of [1, 2, 3]) {
      await vi.waitFor(() => expect(lines()).toHaveLength(round * 2 - 1), 4500)
      for (const socket of sockets) socket.destroy()
      sockets.clear()
      await vi.waitFor(() => expect(lines()).toHaveLength(round * 2), 1000)
    }

    expect(state.connections).toBe(3)

    expect(lines()).toEqual([
      'connected',
      'disconnected',
      'connected',
      'disconnected',
      'connected',
      'disconnected',
    ])

    log.mockRestore()
  }, 15_000)

  it('drops the connection of an indicator that never answers, although it keeps asking', async () => {
    const state = await indicator('ask', () => undefined)

    await vi.waitFor(() => expect(state.closed).toBe(1), {
      timeout: 13_000,
      interval: 200,
    })
  }, 15_000)
})
