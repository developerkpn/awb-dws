import type { IndicatorFrame } from '../../types/indicator'

/** Asks for one weight; the only command ever sent. `MZ` (zero the scale) must never be. */
export const READ_WEIGHT = 'RW\r\n'

/** Flag, gross, sign, exactly seven characters of number, unit. The fixed width exposes a lost digit. */
const WEIGHT_LINE = /^(ST|US),GS,([+-])(?=[ \d.]{7}(?:kg|t)$) *(\d+(?:\.\d+)?)(kg|t)$/

/**
 * Reads one weight line, e.g. `ST,GS,+0012340kg` or `US,GS,+  12.35t`. Anything else gives null, never a guess:
 * damaged text, overload (OL) and net (NT), which depends on a tare kept in the indicator.
 */
export function parseIndicatorLine(line: string): IndicatorFrame | null {
  const match = WEIGHT_LINE.exec(line)

  if (!match) return null

  const [, flag, sign, number, unit] = match
  const kg = Number(number) * (unit === 't' ? 1000 : 1) * (sign === '-' ? -1 : 1)

  return {
    kg: Math.round(kg * 1000) / 1000 || 0,
    flag: flag === 'ST' ? 'stable' : 'unstable',
  }
}

/** Splits a TCP byte stream into lines (CR, LF or CRLF). */
export class LineReader {
  private buffer = ''

  push(chunk: string): string[] {
    this.buffer += chunk

    const lines = this.buffer.split(/\r\n|\r|\n/)

    this.buffer = (lines.pop() ?? '').slice(-200)

    return lines.map((line) => line.trim()).filter(Boolean)
  }
}
