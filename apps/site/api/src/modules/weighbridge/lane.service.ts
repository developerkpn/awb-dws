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
import { bridgeSides } from '../../config/controllers'
import { currentReading, readSteadilySince } from '../../devices'
import { lastScreenOf, publishScreen } from '../../realtime/lane-hub'
import gateRepository from '../gate/gate.repository'
import cctvService from '../cctv/cctv.service'
import driverBlacklistService from '../driver-blacklist/driver-blacklist.service'
import holdService, { kioskHoldMessage } from './hold.service'
import holdRepository from './hold.repository'
import repository, { CCTV_HOLD, HOLD_PHASES, LIMIT_HOLD, OPEN_PHASES } from './lane.repository'
import weighbridge, { WeighingHeldError } from './weighbridge.service'
import { openSide } from './lane.barrier'
import type { KioskReader, LaneCheck, LaneTapInput, LaneTapResult } from '../../types/lane'

/** A repeated tap 2 within this time returns the weight already saved instead of starting a new session. */
const REPEAT_MS = 60_000
const DONE_PHASES = ['COMMITTED', 'EXIT_AUTHORIZED']
/** A screen event older than this is rebuilt from the lane row when a kiosk connects. */
const SCREEN_FRESH_MS = 20_000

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

const ENTRY_MESSAGE = 'Matikan mesin, turun, lalu tap kartu di reader data kiosk.'
const BUSY = 'Timbangan sedang dipakai truk lain. Tunggu sampai selesai.'
const HELD = 'Berat sudah tercatat. Validasi CCTV gagal; tunggu keputusan manajer.'

/** Card, journey and stage of a truck about to use the lane. */
async function check(lane: string, cardNumber: string): Promise<LaneCheck> {
  const refuse = (message: string): LaneCheck => ({
    ok: false,
    result: result(false, lane, 'IDLE', message),
  })

  const registration = await gateRepository.findActiveRegistration(cardNumber)

  if (!registration) return refuse('Kartu tidak dikenal atau perjalanan sudah selesai.')

  let form: WeighingForm

  try {
    form = await weighbridge.form(registration.id)
  } catch {
    return refuse(`Truk belum waktunya ditimbang (tahap ${registration.stageCode}).`)
  }

  const hasDeduction = form.dos.some(
    (line) => Number(line.deductionKg) > 0 || Number(line.deductionPercent) > 0,
  )

  if (form.dos.length > 1 && hasDeduction)
    return refuse('Truk dengan lebih dari satu DO dan potongan ditimbang oleh petugas.')

  return {
    ok: true,
    registrationId: registration.id,
    form,
  }
}

/** A hold whose truck no longer waits for a decision (cancelled, or decided elsewhere) frees the lane. */
async function releaseStaleHold(lane: string, row: Awaited<ReturnType<typeof repository.lane>>) {
  if (!row?.registrationId || !HOLD_PHASES.includes(row.phase)) return row

  const waiting =
    row.phase === CCTV_HOLD
      ? await repository.awaitsCctvDecision(row.registrationId)
      : (await holdRepository.pendingOf(row.registrationId)) !== null

  if (waiting) return row

  await repository.releaseHold(row.registrationId, 'RELEASED', 'Tahanan ditutup.', row.phase)
  screen(lane, 'IDLE')

  return repository.lane(lane)
}

/** The driver's own card on a held lane gets what it waits for; any other card is told the lane is busy. */
function heldText(row: { phase: string; message: string | null }) {
  return row.phase === LIMIT_HOLD ? (row.message ?? BUSY) : HELD
}

/** Tap at the entry barrier: holds the lane for this card until its kiosk taps. Nothing is weighed yet. */
async function enter(lane: string, cardNumber: string): Promise<LaneTapResult> {
  const now = new Date()
  const checked = await check(lane, cardNumber)

  if (!checked.ok) return checked.result

  const { registrationId, form } = checked

  if (
    form.licenseNumber &&
    (await driverBlacklistService.findActiveBlacklistByLicense(form.licenseNumber))
  )
    return result(false, lane, 'IDLE', 'Supir diblokir. Hubungi petugas.')

  const other = await repository.cardOnOtherLane(cardNumber, lane, now)

  if (other) return result(false, lane, 'IDLE', `Kartu sedang dipakai di timbangan ${other.lane}.`)

  const held = await releaseStaleHold(lane, await repository.lane(lane))
  const reading = currentReading(lane, now.getTime())

  if (!reading)
    return result(false, lane, 'IDLE', 'Timbangan tidak terbaca. Hubungi petugas timbang.')

  // Only the truck of an open session may tap in again while the bridge still reads a weight;
  // it keeps its first entry time, so an indicator drop since then still blocks the capture.
  const sameTruck =
    held?.cardNumber === cardNumber && OPEN_PHASES.includes(held.phase) && held.tap1At !== null

  if (reading.kg > env.WB_ZERO_MAX_KG && !sameTruck)
    return result(
      false,
      lane,
      'IDLE',
      held?.cardNumber === cardNumber && held.phase === 'FAULT'
        ? 'Penimbangan sebelumnya gagal. Hubungi petugas timbang.'
        : `${BUSY} (timbangan belum kosong: ${Math.round(reading.kg)} kg)`,
    )

  const expiresAt = new Date(now.getTime() + env.WB_ENTRY_TIMEOUT_SECONDS * 1000)

  const claimed = await repository.claim(
    lane,
    {
      registrationId,
      cardNumber,
      step: form.step,
      expiresAt,
    },
    'ENTRY_ALLOWED',
    now,
    sameTruck && reading.kg > env.WB_ZERO_MAX_KG && held.tap1At ? held.tap1At : now,
  )

  if (!claimed)
    return result(
      false,
      lane,
      'IDLE',
      held && HOLD_PHASES.includes(held.phase) && held.cardNumber === cardNumber
        ? heldText(held)
        : BUSY,
    )

  const message = ENTRY_MESSAGE

  screen(lane, 'ENTRY_ALLOWED', {
    journeyId: registrationId,
    truck: truckOf(form),
    message,
    expiresAt: expiresAt.toISOString(),
  })

  return result(true, lane, 'ENTRY_ALLOWED', message, { registrationId })
}

/** First kiosk tap: checks the truck again and shows its data. Nothing is weighed yet. */
async function verify(
  lane: string,
  cardNumber: string,
  reader: KioskReader,
  now: Date,
): Promise<LaneTapResult> {
  const checked = await check(lane, cardNumber)

  if (!checked.ok) {
    await repository.update(lane, {
      phase: 'FAULT',
      expiresAt: now,
      message: checked.result.message,
    })

    screen(lane, 'FAULT', { message: `${checked.result.message} Hubungi petugas timbang.` })

    return checked.result
  }

  const { registrationId, form } = checked
  const expiresAt = new Date(now.getTime() + env.WB_TAP2_TIMEOUT_SECONDS * 1000)

  if (!(await repository.move(lane, cardNumber, 'ENTRY_ALLOWED', 'TAP1_VERIFIED', { expiresAt })))
    return result(false, lane, 'IDLE', BUSY)

  // The truck has stopped and the driver got out: its position now is the baseline for the weighing.
  void cctvService.lockPosition(registrationId, form.step === 'FIRST' ? 'wb_in' : 'wb_out')

  const message =
    reader === 'both'
      ? 'Periksa data truk. Tap kartu sekali lagi untuk menimbang.'
      : 'Periksa data truk, lalu tap kartu di reader timbang untuk menimbang.'

  screen(lane, 'TAP1_VERIFIED', {
    journeyId: registrationId,
    truck: truckOf(form),
    message,
    expiresAt: expiresAt.toISOString(),
  })

  return result(true, lane, 'TAP1_VERIFIED', message, { registrationId })
}

/** Second kiosk tap: captures the stable indicator weight and saves it with the same rules as the console. */
async function capture(
  input: LaneTapInput,
  session: { registrationId: string; expiresAt: Date; enteredAt: Date | null },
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
    // A drop of the indicator while the truck was on the bridge leaves the weight in doubt.
    if (session.enteredAt && !readSteadilySince(lane, session.enteredAt.getTime(), now.getTime()))
      throw new CustomError('Indikator timbangan sempat terputus sejak truk masuk.', 409)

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

    const committed = {
      journeyId: session.registrationId,
      truck: held?.truck ?? truckOf(form),
      weighingNumber: saved.weighingNumber,
      weightKg,
      netKg: saved.netKg,
    }

    // A failed CCTV check holds the lane in this same write; the manager's decision ends the hold.
    await repository.move(
      lane,
      cardNumber,
      'CAPTURED',
      saved.cctvMessage ? CCTV_HOLD : 'COMMITTED',
      {
        weighingNumber: saved.weighingNumber,
        weightKg,
        netKg: saved.netKg,
        expiresAt: saved.cctvMessage ? null : now,
        message: saved.cctvMessage?.slice(0, 500) ?? null,
      },
    )

    if (saved.cctvMessage) {
      screen(lane, 'FAULT', {
        ...committed,
        held: true,
        message: saved.cctvMessage,
      })

      return result(false, lane, 'FAULT', saved.cctvMessage, {
        registrationId: session.registrationId,
        weighingNumber: saved.weighingNumber,
      })
    }

    screen(lane, 'COMMITTED', committed)

    const command = await openSide(lane, bridgeSides(form.step).exit)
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
    if (error instanceof WeighingHeldError) {
      const message = kioskHoldMessage(error.hold)

      await repository.move(lane, cardNumber, 'CAPTURED', LIMIT_HOLD, {
        weightKg,
        expiresAt: null,
        message: message.slice(0, 500),
      })

      screen(lane, 'FAULT', {
        journeyId: session.registrationId,
        truck: held?.truck,
        weightKg,
        held: true,
        message,
      })

      return result(false, lane, 'FAULT', message, { registrationId: session.registrationId })
    }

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

/** After the manager's CCTV decision: frees the lane and tells the driver which barrier opens. */
async function afterCctvDecision(registrationId: string, decision: 'approve' | 'reject') {
  const approved = decision === 'approve'

  const message = approved
    ? 'Disetujui manajer. Palang keluar terbuka; silakan lanjut.'
    : 'Ditolak manajer. Palang masuk terbuka; mundur keluar dari timbangan.'

  const row = await repository.releaseHold(
    registrationId,
    approved ? 'EXIT_AUTHORIZED' : 'RELEASED',
    message,
  )

  if (!row) return

  const sides = bridgeSides(row.step === 'SECOND' ? 'SECOND' : 'FIRST')

  await openSide(row.lane, approved ? sides.exit : sides.entry)

  screen(row.lane, approved ? 'EXIT_AUTHORIZED' : 'FAULT', {
    journeyId: registrationId,
    weighingNumber: row.weighingNumber ?? undefined,
    weightKg: row.weightKg?.toString(),
    netKg: row.netKg?.toString() ?? null,
    message,
  })
}

export default {
  enter,
  afterCctvDecision,

  /**
   * A kiosk tap of the card let in at the entry barrier (FR-048): the data reader shows the truck, then the
   * capture reader weighs it within WB_TAP2_TIMEOUT_SECONDS. One kiosk reader takes both taps.
   */
  async tap(input: LaneTapInput): Promise<LaneTapResult> {
    const { lane, cardNumber } = input
    const security = await holdService.securityTap(lane, cardNumber)

    if (security) {
      if (security.ok) screen(lane, 'FAULT', { message: security.message })

      return result(security.ok, lane, security.ok ? 'RELEASED' : 'IDLE', security.message, {
        registrationId: security.registrationId,
      })
    }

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

    if (open && mine && row.registrationId && row.expiresAt) {
      if (row.phase === 'ENTRY_ALLOWED')
        return input.reader === 'capture'
          ? result(false, lane, 'ENTRY_ALLOWED', 'Tap kartu di reader data dulu.')
          : verify(lane, cardNumber, input.reader, now)

      if (input.reader === 'data')
        return result(
          true,
          lane,
          'TAP1_VERIFIED',
          'Data truk sudah tampil. Tap kartu di reader timbang untuk menimbang.',
          { registrationId: row.registrationId },
        )

      return capture(
        input,
        {
          registrationId: row.registrationId,
          expiresAt: row.expiresAt,
          enteredAt: row.tap1At,
        },
        now,
      )
    }

    if (row && HOLD_PHASES.includes(row.phase))
      return result(false, lane, 'FAULT', mine ? heldText(row) : BUSY, {
        registrationId: mine ? (row.registrationId ?? undefined) : undefined,
      })

    if (open) return result(false, lane, 'IDLE', BUSY)

    return result(false, lane, 'IDLE', 'Tap kartu di palang masuk dulu.')
  },

  /** What the kiosk shows on connect: the last event, or the lane's saved state after a restart. */
  async screenOf(lane: string): Promise<LaneScreenEvent> {
    const now = new Date()
    const last = lastScreenOf(lane)

    if (last && (last.held || now.getTime() - Date.parse(last.at) < SCREEN_FRESH_MS)) return last

    const row = await repository.lane(lane)

    if (row && HOLD_PHASES.includes(row.phase))
      return {
        laneId: lane,
        phase: 'FAULT',
        held: true,
        at: now.toISOString(),
        journeyId: row.registrationId ?? undefined,
        weighingNumber: row.weighingNumber ?? undefined,
        weightKg: row.weightKg?.toString(),
        message: row.message ?? heldText(row),
      }

    const open = row && OPEN_PHASES.includes(row.phase) && row.expiresAt && row.expiresAt > now

    if (!open || !row.expiresAt)
      return {
        laneId: lane,
        phase: 'IDLE',
        at: now.toISOString(),
      }

    const entry = row.phase === 'ENTRY_ALLOWED'

    return {
      laneId: lane,
      phase: entry ? 'ENTRY_ALLOWED' : 'TAP1_VERIFIED',
      at: now.toISOString(),
      journeyId: row.registrationId ?? undefined,
      expiresAt: row.expiresAt.toISOString(),
      message: entry ? ENTRY_MESSAGE : 'Tap kartu sekali lagi untuk menimbang.',
    }
  },
}
