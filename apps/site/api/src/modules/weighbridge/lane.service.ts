import {
  weighingFirstInput,
  weighingSecondInput,
  type LaneScreenEvent,
  type LaneTruck,
  type WbSessionPhase,
  type WeighingForm,
} from '@awb/contracts'
import { CustomError, ValidationError } from '@awb/server-core'
import { env } from '../../config/env'
import { currentReading } from '../../devices'
import { lastScreenOf, publishScreen } from '../../realtime/lane-hub'
import gateRepository from '../gate/gate.repository'
import repository, { OPEN_PHASES } from './lane.repository'
import weighbridge from './weighbridge.service'
import type { LaneTapInput, LaneTapResult } from '../../types/lane'

/** A repeated tap 2 within this time returns the weight already saved instead of starting a new session. */
const REPEAT_MS = 60_000
const DONE_PHASES = ['COMMITTED', 'EXIT_AUTHORIZED']

const errorText = (error: unknown) => {
  if (error instanceof ValidationError) {
    const first = Object.values(error.details).flat()[0]

    if (first) return first
  }

  return error instanceof Error ? error.message : String(error)
}

function truckOf(form: WeighingForm): LaneTruck {
  return {
    registrationNumber: form.registrationNumber,
    plateNumber: form.plateNumber,
    driverName: form.driverName ?? '',
    step: form.step,
    doNumbers: form.dos.map((line) => line.doNumber),
    commodityName: form.dos[0]?.commodityName ?? null,
  }
}

function screen(lane: string, phase: WbSessionPhase, extra: Partial<LaneScreenEvent> = {}) {
  publishScreen({
    laneId: lane,
    phase,
    at: new Date().toISOString(),
    ...extra,
  })
}

const result = (
  ok: boolean,
  lane: string,
  phase: WbSessionPhase,
  message: string,
  extra: Partial<LaneTapResult> = {},
): LaneTapResult => ({
  ok,
  lane,
  phase,
  message,
  ...extra,
})

/** Tap 1: checks card, journey and stage, then holds the lane for this card. Nothing is weighed yet. */
async function verify(lane: string, cardNumber: string, now: Date): Promise<LaneTapResult> {
  const registration = await gateRepository.findActiveRegistration(cardNumber)

  if (!registration)
    return result(false, lane, 'IDLE', 'Kartu tidak dikenal atau perjalanan sudah selesai.')

  let form: WeighingForm

  try {
    form = await weighbridge.form(registration.id)
  } catch {
    return result(
      false,
      lane,
      'IDLE',
      `Truk belum waktunya ditimbang (tahap ${registration.stageCode}).`,
    )
  }

  if (form.step === 'SECOND' && form.dos.length !== 1)
    return result(false, lane, 'IDLE', 'Truk dengan lebih dari satu DO ditimbang oleh petugas.')

  const expiresAt = new Date(now.getTime() + env.WB_TAP2_TIMEOUT_SECONDS * 1000)

  const claimed = await repository.claim(
    lane,
    {
      registrationId: registration.id,
      cardNumber,
      step: form.step,
      expiresAt,
    },
    now,
  )

  if (!claimed)
    return result(false, lane, 'IDLE', 'Timbangan sedang dipakai truk lain. Tunggu sampai selesai.')

  const message = 'Periksa data truk. Tap kartu sekali lagi untuk menimbang.'

  screen(lane, 'TAP1_VERIFIED', {
    journeyId: registration.id,
    truck: truckOf(form),
    message,
    expiresAt: expiresAt.toISOString(),
  })

  return result(true, lane, 'TAP1_VERIFIED', message, { registrationId: registration.id })
}

/** Tap 2: captures the stable indicator weight and saves it with the same rules as the console. */
async function capture(
  input: LaneTapInput,
  session: { registrationId: string; expiresAt: Date },
  now: Date,
): Promise<LaneTapResult> {
  const { lane, cardNumber } = input
  const held = lastScreenOf(lane)

  if (!(await repository.move(lane, cardNumber, 'TAP1_VERIFIED', 'CAPTURED')))
    return result(false, lane, 'CAPTURED', 'Berat sedang direkam.')

  const reading = currentReading(lane, now.getTime())

  const refusal = !reading
    ? 'Timbangan tidak terbaca. Hubungi petugas timbang.'
    : reading.kg < env.WB_MIN_CAPTURE_KG
      ? 'Truk belum berada di atas timbangan.'
      : !reading.stable
        ? 'Berat belum stabil. Tunggu sebentar lalu tap lagi.'
        : null

  if (refusal || !reading) {
    await repository.move(lane, cardNumber, 'CAPTURED', 'TAP1_VERIFIED')

    screen(lane, 'TAP1_VERIFIED', {
      journeyId: session.registrationId,
      truck: held?.truck,
      expiresAt: session.expiresAt.toISOString(),
      message: refusal ?? '',
    })

    return result(false, lane, 'TAP1_VERIFIED', refusal ?? '', {
      registrationId: session.registrationId,
    })
  }

  const weightKg = String(Math.round(reading.kg * 1000) / 1000)

  try {
    const form = await weighbridge.form(session.registrationId)

    const header = {
      deliveryNote: form.deliveryNote ?? '',
      isDifferentEstate: form.isDifferentEstate,
      ticketRemark: form.ticketRemark ?? '',
      reportRemark: form.reportRemark ?? '',
      sealNumber: form.sealNumber ?? '',
      additionalInfo: form.additionalInfo ?? '',
      weightKg,
    }

    const operatorId = await repository.kioskOperatorId(env.KIOSK_OPERATOR_USERNAME)

    const saved =
      form.step === 'FIRST'
        ? await weighbridge.first(
            session.registrationId,
            weighingFirstInput.parse(header),
            operatorId,
            '',
            lane,
          )
        : await weighbridge.second(
            session.registrationId,
            weighingSecondInput.parse(header),
            operatorId,
            '',
            lane,
          )

    await repository.update(lane, {
      phase: 'COMMITTED',
      weighingNumber: saved.weighingNumber,
      weightKg,
      netKg: saved.netKg,
      expiresAt: now,
      message: null,
    })

    const committed = {
      journeyId: session.registrationId,
      truck: held?.truck ?? truckOf(form),
      weighingNumber: saved.weighingNumber,
      weightKg,
      netKg: saved.netKg,
    }

    screen(lane, 'COMMITTED', committed)

    const command = input.release()
    const message = 'Berat tercatat. Silakan kembali ke kendaraan.'

    await repository.update(lane, { phase: 'EXIT_AUTHORIZED' })

    screen(lane, 'EXIT_AUTHORIZED', {
      ...committed,
      message,
    })

    return result(true, lane, 'EXIT_AUTHORIZED', message, {
      registrationId: session.registrationId,
      weighingNumber: saved.weighingNumber,
      command,
    })
  } catch (error) {
    if (!(error instanceof CustomError)) {
      await repository.move(lane, cardNumber, 'CAPTURED', 'TAP1_VERIFIED')
      throw error
    }

    const message = `${errorText(error)} Hubungi petugas timbang.`

    await repository.update(lane, {
      phase: 'FAULT',
      expiresAt: now,
      message: message.slice(0, 500),
    })

    screen(lane, 'FAULT', {
      journeyId: session.registrationId,
      truck: held?.truck,
      message,
    })

    return result(false, lane, 'FAULT', message, { registrationId: session.registrationId })
  }
}

export default {
  /**
   * A card tap on the lane's kiosk reader (FR-048). The first tap of a card holds the lane and shows its data;
   * the same card again within WB_TAP2_TIMEOUT_SECONDS captures the weight. Another card waits.
   */
  async tap(input: LaneTapInput): Promise<LaneTapResult> {
    const { lane, cardNumber } = input
    const now = new Date()
    const row = await repository.lane(lane)
    const mine = row?.cardNumber === cardNumber

    if (
      row &&
      mine &&
      row.weighingNumber &&
      DONE_PHASES.includes(row.phase) &&
      now.getTime() - row.updatedAt.getTime() < REPEAT_MS
    ) {
      return result(true, lane, row.phase as WbSessionPhase, 'Berat sudah tercatat.', {
        registrationId: row.registrationId ?? undefined,
        weighingNumber: row.weighingNumber,
      })
    }

    const open = row && OPEN_PHASES.includes(row.phase) && row.expiresAt && row.expiresAt > now

    if (open && mine && row.registrationId && row.expiresAt)
      return capture(
        input,
        {
          registrationId: row.registrationId,
          expiresAt: row.expiresAt,
        },
        now,
      )

    return verify(lane, cardNumber, now)
  },

  /** What the kiosk shows on connect: the last event, or the lane's saved state after a restart. */
  async screenOf(lane: string): Promise<LaneScreenEvent> {
    const last = lastScreenOf(lane)

    if (last) return last

    const row = await repository.lane(lane)
    const now = new Date()
    const open = row && OPEN_PHASES.includes(row.phase) && row.expiresAt && row.expiresAt > now

    return {
      laneId: lane,
      phase: open ? 'TAP1_VERIFIED' : 'IDLE',
      at: now.toISOString(),
      ...(open && row.expiresAt
        ? {
            journeyId: row.registrationId ?? undefined,
            expiresAt: row.expiresAt.toISOString(),
            message: 'Tap kartu sekali lagi untuk menimbang.',
          }
        : {}),
    }
  },
}
