import { z } from 'zod'

/** A card tap posted by a controller or reader over HTTP; the controller is the caller's IP. */
export const gateTapInput = z.object({
  card_no: z
    .string()
    .trim()
    .regex(/^\d{1,40}$/),
})
export type GateTapInput = z.input<typeof gateTapInput>

export const gateSirenInput = z.object({
  seconds: z.coerce.number().int().min(1).max(60).default(5),
})
export type GateSirenInput = z.input<typeof gateSirenInput>

export const gateCommandResults = ['sent', 'not_connected', 'not_found', 'not_applicable'] as const
export type GateCommandResultValue = (typeof gateCommandResults)[number]

export interface GateTapResponse {
  success: boolean
  message: string
  outcome: 'opened' | 'recorded' | 'rejected' | 'bypass' | 'ignored'
  command: GateCommandResultValue | null
  data: {
    card_no: string
    controller_ip: string
    wb_usage: string | null
    wb_side: string | null
    registration_id: string | null
    stage_code: string | null
  }
}
