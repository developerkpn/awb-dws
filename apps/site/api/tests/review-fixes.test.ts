import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { parseGateConfig } from '../src/config/controllers'
import { prisma } from '../src/config/prisma'
import { GateStation } from '../src/devices/controller/gate.station'
import { reportDayOf } from '../src/lib/plant-time'
import driverBlacklistService from '../src/modules/driver-blacklist/driver-blacklist.service'
import type { ControllerBoard, GateHandlers } from '../src/types/controller'
import type { MobileAuthUser } from '../src/types/tcs'

const manager: MobileAuthUser = {
  id: 'review-manager',
  username: 'review_manager',
  name: 'Review Manager',
  isActive: true,
  roles: ['manager'],
  roleLabels: { manager: 'Manager' },
}

describe('report day in WIB', () => {
  it('uses the plant clock, not the server clock', () => {
    // 23:30 UTC is 06:30 WIB the next day, still before the 07:00 day start.
    expect(reportDayOf(new Date('2026-12-10T23:30:00Z'))).toBe('2026-12-10')
    // 03:00 UTC is 10:00 WIB.
    expect(reportDayOf(new Date('2026-12-11T03:00:00Z'))).toBe('2026-12-11')
    expect(reportDayOf(new Date('2026-12-11T00:00:00Z'))).toBe('2026-12-11')
  })
})

describe('board serving both WB sides', () => {
  const row = (id: number, wbSide: string, openCmd: string) => ({
    id,
    host: '10.0.0.1',
    port: 50000,
    usage: 'WB1',
    wbSide,
    isWbController: true,
    sensorCount: 1,
    gate: parseGateConfig(JSON.stringify({ open_cmd: openCmd })),
  })

  const board: ControllerBoard = [row(1, 'side_a', 'OPEN1'), row(2, 'side_b', 'OPEN5')]

  const handlers: GateHandlers = {
    onTap: async ({ controllers, open }) => ({
      outcome: 'opened',
      message: '',
      controller: controllers[1]!,
      command: open(controllers[1]!),
    }),
    onKioskTap: async () => {
      throw new Error('no kiosk taps here')
    },
    onEvent: () => {},
  }

  it('opens the side the tap resolved to, and the side asked for from the app', async () => {
    const station = new GateStation(board, handlers)
    const send = vi.spyOn(station.connection, 'sendCommand').mockReturnValue(true)

    await station.handleTap('7700000001', 'controller')
    expect(send).toHaveBeenCalledWith('OPEN5')
    expect(send).not.toHaveBeenCalledWith('OPEN1')

    send.mockClear()
    station.open(1)
    expect(send).toHaveBeenCalledWith('OPEN1')
    station.stop()
  })
})

describe('blacklist by normalized SIM', () => {
  const plate = 'B REVIEW 1'

  beforeAll(async () => {
    await prisma.driverInfraction.deleteMany({
      where: { plateNumber: plate },
    })
  })

  afterAll(async () => {
    await prisma.driverInfraction.deleteMany({
      where: { plateNumber: plate },
    })
  })

  it('blacklists and unblacklists every spelling of the same SIM', async () => {
    const base = {
      driverName: 'REVIEW',
      plateNumber: plate,
      gateType: 'IN',
    }

    const dashed = await prisma.driverInfraction.create({
      data: {
        ...base,
        licenseNumber: '9008-1529-0110',
      },
    })

    await prisma.driverInfraction.create({
      data: {
        ...base,
        licenseNumber: '900815290110',
      },
    })

    await prisma.driverInfraction.create({
      data: {
        ...base,
        licenseNumber: '9008 1529 0111',
      },
    })

    await prisma.driverInfraction.create({
      data: {
        ...base,
        licenseNumber: '9008\u00A01529\u00A00110',
      },
    })

    const statuses = async () =>
      (
        await prisma.driverInfraction.findMany({
          where: { plateNumber: plate },
          orderBy: { id: 'asc' },
        })
      ).map((r) => r.status)

    await driverBlacklistService.blacklistDriver(manager, dashed.id, 'test')
    expect(await statuses()).toEqual(['blacklisted', 'blacklisted', 'flagged', 'blacklisted'])

    await driverBlacklistService.unblacklistDriver(manager, dashed.id)
    expect(await statuses()).toEqual(['flagged', 'flagged', 'flagged', 'flagged'])
  })
})

describe('board over a real TCP connection', () => {
  let server: Server
  let received = ''
  const sockets: Socket[] = []

  beforeAll(async () => {
    server = createServer((socket) => {
      sockets.push(socket)

      socket.on('data', (d) => {
        received += d.toString('latin1')

        // INFO is answered with every input off, as an empty bridge.
        if (d.toString('latin1').includes('INFO')) socket.write(':INP10;:INP20;:INP30;')
      })
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  })

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

  const sideConfig = (port: number, id: number, wbSide: string, gate: Record<string, unknown>) => ({
    id,
    host: '127.0.0.1',
    port,
    usage: 'WB1',
    wbSide,
    isWbController: true,
    sensorCount: 1,
    gate: parseGateConfig(
      JSON.stringify({
        traffic_mode: 'toggle',
        ...gate,
      }),
    ),
  })

  const run = async (
    board: ControllerBoard,
    act: (station: GateStation) => void | Promise<void>,
  ) => {
    received = ''

    const events: string[] = []

    const station = new GateStation(board, {
      onTap: async () => {
        throw new Error('no taps here')
      },
      onKioskTap: async () => {
        throw new Error('no kiosk taps here')
      },
      onEvent: ({ eventType }) => events.push(eventType),
    })

    station.start()
    await vi.waitFor(() => expect(station.connection.status).toBe('connected'), { timeout: 3_000 })
    await act(station)
    await new Promise((resolve) => setTimeout(resolve, 300))
    station.stop()

    return events
  }

  it('sends side B open on its own and toggles its own light once for two opens', async () => {
    const port = (server.address() as AddressInfo).port

    const events = await run(
      [
        sideConfig(port, 1, 'side_a', {
          open_cmd: 'OPEN1',
          close_cmd: 'OPEN2',
          tracked_inputs: [1, 2],
          traffic_toggle_cmd: 'OPEN7',
        }),
        sideConfig(port, 2, 'side_b', {
          open_cmd: 'OPEN5',
          close_cmd: 'OPEN6',
          tracked_inputs: [3, 4],
          traffic_toggle_cmd: 'OPEN8',
        }),
      ],
      (station) => {
        expect(station.open(2)).toBe('sent')
        expect(station.open(2)).toBe('sent')
      },
    )

    expect(events).not.toContain('config_conflict')
    expect(received).not.toContain('OPEN1')
    expect(received).not.toContain('OPEN7')
    expect(received.match(/OPEN5/g)).toHaveLength(2)
    expect(received.match(/OPEN8/g)).toHaveLength(1)
  })

  it('keeps a side with clashing config to opening only, so the shared light flips once', async () => {
    const port = (server.address() as AddressInfo).port
    const same = { traffic_toggle_cmd: 'OPEN7' }

    const events = await run(
      [
        sideConfig(port, 1, 'side_a', {
          ...same,
          open_cmd: 'OPEN1',
        }),
        sideConfig(port, 2, 'side_b', {
          ...same,
          open_cmd: 'OPEN5',
        }),
      ],
      (station) => {
        expect(station.open(1)).toBe('sent')
        expect(station.open(2)).toBe('sent')
      },
    )

    expect(events).toContain('config_conflict')
    expect(events).toContain('barrier_no_autoclose')
    expect(received).toContain('OPEN1')
    expect(received).toContain('OPEN5')
    expect(received.match(/OPEN7/g)).toHaveLength(1)
  })

  it('opens the first WB row when the app passes the id of a non-WB row on the board', async () => {
    const port = (server.address() as AddressInfo).port

    const reader = {
      ...sideConfig(port, 9, 'side_a', {}),
      isWbController: false,
      usage: 'sampling',
    }

    await run([sideConfig(port, 1, 'side_a', { open_cmd: 'OPEN1' }), reader], (station) => {
      expect(station.open(9)).toBe('sent')
    })

    expect(received).toContain('OPEN1')
  })

  it('closes a barrier opened through a side that shares its open command', async () => {
    const port = (server.address() as AddressInfo).port

    const quick = {
      max_open_seconds: 1,
      all_clear_hold_seconds: 0,
    }

    await run(
      [sideConfig(port, 1, 'side_a', quick), sideConfig(port, 2, 'side_b', quick)],
      async (station) => {
        expect(station.open(2)).toBe('sent')
        await vi.waitFor(() => expect(received).toContain('OPEN2'), { timeout: 5_000 })
      },
    )

    expect(received.match(/OPEN1/g)).toHaveLength(1)
  })

  it('logs a refused connect as connect_failed and a dropped link as connection_lost', async () => {
    const port = (server.address() as AddressInfo).port
    const events: string[] = []

    const handlers = {
      onTap: async () => {
        throw new Error('no taps here')
      },
      onKioskTap: async () => {
        throw new Error('no kiosk taps here')
      },
      onEvent: ({ eventType }: { eventType: string }) => events.push(eventType),
    }

    const dropped = new GateStation([sideConfig(port, 1, 'side_a', {})], handlers)

    dropped.start()
    await vi.waitFor(() => expect(dropped.connection.status).toBe('connected'), { timeout: 3_000 })
    sockets.at(-1)!.destroy()
    await vi.waitFor(() => expect(events).toContain('connection_lost'), { timeout: 3_000 })
    dropped.stop()

    const closed = createServer()

    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve))

    const closedPort = (closed.address() as AddressInfo).port

    await new Promise<void>((resolve) => closed.close(() => resolve()))

    const refused = new GateStation([sideConfig(closedPort, 1, 'side_a', {})], handlers)

    refused.start()
    await vi.waitFor(() => expect(events).toContain('connect_failed'), { timeout: 3_000 })
    refused.stop()
  })

  it('keeps retrying a dead board every few seconds, records the outage once and recovers', async () => {
    const board = createServer((socket) => sockets.push(socket))

    await new Promise<void>((resolve) => board.listen(0, '127.0.0.1', resolve))

    const { port } = board.address() as AddressInfo

    await new Promise<void>((resolve) => board.close(() => resolve()))

    const events: string[] = []

    const station = new GateStation([sideConfig(port, 1, 'side_a', {})], {
      onTap: async () => {
        throw new Error('no taps here')
      },
      onKioskTap: async () => {
        throw new Error('no kiosk taps here')
      },
      onEvent: ({ eventType }) => events.push(eventType),
    })

    let attempts = 0

    station.connection.on('status', (status) => {
      if (status === 'connecting') attempts += 1
    })

    station.start()
    await vi.waitFor(() => expect(attempts).toBeGreaterThanOrEqual(4), { timeout: 12_000 })
    expect(events).toEqual(['connecting', 'connect_failed'])

    await new Promise<void>((resolve) => board.listen(port, '127.0.0.1', resolve))
    await vi.waitFor(() => expect(station.connection.status).toBe('connected'), { timeout: 5_000 })
    station.stop()
    sockets.at(-1)?.destroy()
    await new Promise<void>((resolve) => board.close(() => resolve()))

    expect(events.slice(0, 3)).toEqual(['connecting', 'connect_failed', 'connected'])
  }, 20_000)
})
