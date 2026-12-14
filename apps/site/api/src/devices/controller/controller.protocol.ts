import type { ControllerMessage } from '../../types/controller'

const MAX_BUFFER = 4096

/** `:` + command + `!` + terminator, in ASCII. */
export function buildCommand(command: string, terminator: string): string {
  return `:${command}!${terminator}`
}

/** Splits the byte stream into `:<body>!` / `:INP<n><0/1>;` messages; keeps a cut-off message for the next chunk. */
export class ControllerFrameReader {
  private buffer = ''

  push(chunk: Buffer): ControllerMessage[] {
    this.buffer += chunk.toString('latin1')
    const messages: ControllerMessage[] = []

    for (;;) {
      const start = this.buffer.indexOf(':')

      if (start < 0) {
        this.buffer = ''
        break
      }

      const rest = this.buffer.slice(start + 1)
      const end = rest.search(/[!;]/)

      if (end < 0) {
        this.buffer = rest.length > MAX_BUFFER ? '' : this.buffer.slice(start)
        break
      }

      const body = rest.slice(0, end)
      const restart = body.lastIndexOf(':')

      this.buffer = rest.slice(end + 1)

      if (restart >= 0) {
        messages.push(parseMessage(body.slice(restart + 1)))
      } else {
        messages.push(parseMessage(body))
      }
    }

    return messages
  }
}

export function parseMessage(body: string): ControllerMessage {
  const text = body.trim()
  let match = /^W([1-9])(\d+)$/.exec(text)

  if (match?.[2])
    return {
      type: 'tap',
      reader: Number(match[1]),
      cardNumber: match[2],
    }

  if (text.toUpperCase() === 'PINGOK') return { type: 'pong' }

  match = /^OUT([1-9])([01])$/.exec(text)

  if (match)
    return {
      type: 'relay',
      output: Number(match[1]),
      on: match[2] === '1',
    }

  match = /^INP([1-9])([01])$/.exec(text)

  if (match)
    return {
      type: 'inputs',
      inputs: { [Number(match[1])]: match[2] === '1' },
    }

  if (/^IN[1-9](ON|OFF)/.test(text)) {
    const inputs: Record<number, boolean> = {}

    for (const [, input, state] of text.matchAll(/IN([1-9])(ON|OFF)/g)) {
      inputs[Number(input)] = state === 'ON'
    }

    return {
      type: 'inputs',
      inputs,
    }
  }

  return {
    type: 'unknown',
    text,
  }
}
