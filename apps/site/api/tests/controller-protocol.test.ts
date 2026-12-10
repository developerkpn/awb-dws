import { describe, expect, it } from 'vitest'
import { parseGateConfig } from '../src/config/controllers'
import { BarrierAutoClose } from '../src/devices/controller/barrier-auto-close'
import { buildCommand, ControllerFrameReader } from '../src/devices/controller/controller.protocol'

const chunk = (text: string) => Buffer.from(text, 'latin1')

describe('controller frames', () => {
  it('splits messages that arrive together and keeps a cut-off one', () => {
    const reader = new ControllerFrameReader()

    expect(reader.push(chunk(':W11158671994!:PINGOK!:OUT11!:INP41;:W2'))).toEqual([
      {
        type: 'tap',
        reader: 1,
        cardNumber: '1158671994',
      },
      { type: 'pong' },
      {
        type: 'relay',
        output: 1,
        on: true,
      },
      {
        type: 'inputs',
        inputs: { 4: true },
      },
    ])

    expect(reader.push(chunk('0001234567!'))).toEqual([
      {
        type: 'tap',
        reader: 2,
        cardNumber: '0001234567',
      },
    ])
  })

  it('reads the INFO status and skips noise before a message', () => {
    const reader = new ControllerFrameReader()

    expect(reader.push(chunk('\r\nxx:IN1ONIN2OFFIN3OFFIN4ONOUT1OFFOUT2OFF!'))).toEqual([
      {
        type: 'inputs',
        inputs: {
          1: true,
          2: false,
          3: false,
          4: true,
        },
      },
    ])
  })

  it('frames commands with the configured terminator', () => {
    expect(buildCommand('OPEN1', '\r\n')).toBe(':OPEN1!\r\n')
    expect(buildCommand('PING', '')).toBe(':PING!')
  })

  it('falls back to the defaults for missing or invalid gate_config keys', () => {
    const gate = parseGateConfig('{"open_cmd":"OPEN5","input_count":2,"traffic_mode":"blink"}')

    expect(gate.openCmd).toBe('OPEN5')
    expect(gate.closeCmd).toBe('OPEN2')
    expect(gate.trackedInputs).toEqual([1, 2])
    expect(gate.trafficMode).toBe('latch')
    expect(parseGateConfig('not json').trackedInputs).toEqual([1, 2, 3])
  })
})

describe('barrier auto-close', () => {
  const gate = parseGateConfig(null)

  const sends = (actions: ReturnType<BarrierAutoClose['tick']>) =>
    actions.flatMap((a) => ('send' in a ? [a.send] : []))

  const allOff = {
    1: false,
    2: false,
    3: false,
  }

  it('closes 2 s after the truck has passed and settles 5 s after OPEN2', () => {
    const barrier = new BarrierAutoClose(gate)

    expect(sends(barrier.noteOpened(0))).toEqual(['OUT3ON'])
    expect(sends(barrier.tick(0))).toEqual(['INFO'])

    barrier.onInputs(
      {
        1: true,
        2: false,
        3: false,
      },
      1_000,
    )

    expect(barrier.state).toBe('VEHICLE_PRESENT')
    barrier.onInputs(allOff, 10_000)
    expect(barrier.state).toBe('ALL_CLEAR_HOLD')
    expect(sends(barrier.tick(11_000))).not.toContain('OPEN2')
    expect(sends(barrier.tick(12_000))).toEqual(['OPEN2', 'OUT3OFF'])
    expect(barrier.state).toBe('CLOSING')
    barrier.tick(17_000)
    expect(barrier.state).toBe('CLOSED_IDLE')
  })

  it('toggles the traffic light only when the barrier was closed', () => {
    const barrier = new BarrierAutoClose(
      parseGateConfig('{"traffic_mode":"toggle","traffic_toggle_cmd":"OPEN3"}'),
    )

    expect(sends(barrier.noteOpened(0))).toEqual(['OPEN3'])
    expect(sends(barrier.noteOpened(1_000))).toEqual([])
  })

  it('reopens when an input turns on while closing', () => {
    const barrier = new BarrierAutoClose(gate)

    barrier.noteOpened(0)
    barrier.onInputs({ 1: true }, 1_000)
    barrier.onInputs(allOff, 2_000)
    barrier.tick(4_000)
    barrier.onInputs({ 2: true }, 4_500)
    expect(sends(barrier.tick(5_000))).toEqual(['OPEN1', 'OUT3ON', 'INFO'])
    expect(barrier.state).toBe('VEHICLE_PRESENT')
  })

  it('never closes on unknown inputs, closes an unused open barrier after 120 s', () => {
    const barrier = new BarrierAutoClose(gate)

    barrier.noteOpened(0)
    expect(sends(barrier.tick(120_000))).not.toContain('OPEN2')
    barrier.onInputs(allOff, 120_500)
    expect(sends(barrier.tick(121_000))).toEqual(['OPEN2', 'OUT3OFF'])
  })

  it('alerts barrier_blocked after 120 s with an input still on, every 60 s', () => {
    const barrier = new BarrierAutoClose(gate)
    const alerts = (now: number) => barrier.tick(now).filter((a) => 'alert' in a).length

    barrier.noteOpened(0)

    barrier.onInputs(
      {
        1: true,
        2: false,
        3: false,
      },
      1_000,
    )

    expect(alerts(119_000)).toBe(0)
    expect(alerts(120_000)).toBe(1)
    expect(alerts(150_000)).toBe(0)
    expect(alerts(180_000)).toBe(1)
  })

  it('retries OPEN2 on the next tick when it could not be sent', () => {
    const barrier = new BarrierAutoClose(gate)

    barrier.noteOpened(0)
    barrier.onInputs({ 1: true }, 1_000)
    barrier.onInputs(allOff, 2_000)
    barrier.tick(4_000)
    barrier.noteCloseFailed(4_000)
    expect(sends(barrier.tick(5_000))).toContain('OPEN2')
  })
})
