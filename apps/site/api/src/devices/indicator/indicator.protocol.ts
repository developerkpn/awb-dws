import type { IndicatorFrame } from '../../types/indicator'

/**
 * Reads one line of a continuous-output indicator, e.g. `ST,GS,+0012340kg` or `US,GS,+  12.35t`.
 * A net (NT) frame is skipped: it depends on a tare kept in the indicator. Format confirmed at the site survey.
 */
export function parseIndicatorLine(line: string): IndicatorFrame | null {
  if (/\bNT\b/i.test(line)) return null

  const number = /([+-])?\s*(\d+(?:\.\d+)?)\s*(kg|t)?\b/gi
  const matches = [...line.replace(/,(?=\d{3}\b)/g, '').matchAll(number)]
  // The number with a unit is the weight; without units, the last number on the line.
  const match = matches.find((found) => found[3]) ?? matches.at(-1)

  if (!match?.[2]) return null

  const sign = match[1] === '-' ? -1 : 1
  const unit = match[3]?.toLowerCase() === 't' ? 1000 : 1
  const flag = /\bST\b/i.test(line) ? 'stable' : /\bUS\b|\bOL\b/i.test(line) ? 'unstable' : null

  return {
    kg: Math.round(sign * Number(match[2]) * unit * 1000) / 1000,
    flag,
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
