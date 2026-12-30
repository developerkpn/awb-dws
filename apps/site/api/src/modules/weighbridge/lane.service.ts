import {
  weighingFirstInput,
  weighingSecondInput,
  type LaneScreenEvent,
  type LaneTruck,
  type WbSessionPhase,
  type WeighingForm,
} from '@awb/contracts'
import { CustomError, ValidationError, inLanguage } from '@awb/server-core'
import { env } from '../../config/env'
import { bridgeSides, hasKiosk, loadControllers } from '../../config/controllers'
import { currentReading, readsEmpty, readSteadilySince } from '../../devices'
import { lastScreenOf, publishScreen } from '../../realtime/lane-hub'
import gateRepository from '../gate/gate.repository'
import journeyService from '../journey/journey.service'
import cctvService from '../cctv/cctv.service'
import driverBlacklistService from '../driver-blacklist/driver-blacklist.service'
import holdService, { kioskHoldMessage } from './hold.service'
import holdRepository from './hold.repository'
import repository, {
  CCTV_HOLD,
  HOLD_PHASES,
  isRecording,
  LIMIT_HOLD,
  OPEN_PHASES,
  UNWEIGHED_PHASES,
} from './lane.repository'
import weighbridge, { WeighingHeldError } from './weighbridge.service'
import { openAhead, openBehind } from './lane.barrier'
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
  const tares = form.tareHistory.records.map((record) => Number(record.tareKg))
  const relations = [...new Set(form.dos.map((line) => line.relationName).filter(Boolean))]

  return {
    registrationNumber: form.registrationNumber,
    plateNumber: form.plateNumber,
    driverName: form.driverName ?? '',
    step: form.step,
    doNumbers: form.dos.map((line) => line.doNumber),
    commodityName: form.dos[0]?.commodityName ?? null,
    relationName: relations.join(', ') || null,
    firstWeightKg: form.weighing?.firstWeightKg ?? null,
    defaultTareKg: tares.length
      ? String(Math.round(tares.reduce((sum, kg) => sum + kg, 0) / tares.length))
      : null,
    isTareChecked: form.tareHistory.isChecked,
    deductionPercents: [
      ...new Set(form.dos.map((line) => String(Number(line.deductionPercent) || 0))),
    ].filter((percent) => percent !== '0'),
    deductionKg: String(form.dos.reduce((sum, line) => sum + (Number(line.deductionKg) || 0), 0)),
    sortationKg: null,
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

  return {
    ok: true,
    registrationId: registration.id,
    form,
  }
}

/** The truck of a lane row for a screen rebuilt after a reload; none once it left its weighbridge stage. */
async function truckOfRow(registrationId: string | null) {
  if (!registrationId) return undefined

  try {
    return truckOf(await weighbridge.form(registrationId))
  } catch {
    return undefined
  }
}

/** Whether both kiosk taps of the lane go to one reader; undefined when it has no kiosk reader. */
async function sameReaderOf(lane: string) {
  const kiosk = (await loadControllers()).find(
    (c) => c.isWbController && c.usage === lane && hasKiosk(c),
  )

  return kiosk ? kiosk.gate.captureReader === null : undefined
}

/**
 * A security card before the truck's weight (wrong data, a timeout or a fault), or again when the barrier did not
 * open: nothing is saved and the truck backs off. Null when no such truck is on the bridge.
 */
async function securityCancel(lane: string, cardNumber: string): Promise<LaneTapResult | null> {
  const card = await holdRepository.securityCard(cardNumber)

  if (!card) return null

  const row = await repository.lane(lane)

  const registrationId = row?.registrationId

  if (
    !row ||
    !registrationId ||
    // CAPTURED counts once its recording stopped halfway, e.g. at a restart.
    !(
      [...UNWEIGHED_PHASES, 'RELEASED'].includes(row.phase) ||
      (row.phase === 'CAPTURED' && !isRecording(row, new Date()))
    ) ||
    (row.phase !== 'RELEASED' && (await repository.isWeighed(registrationId, row.step)))
  )
    return null

  const open =
    !['FAULT', 'RELEASED'].includes(row.phase) &&
    row.expiresAt !== null &&
    row.expiresAt > new Date()

  // Past its session a bridge that reads empty has no truck; without a reading security sees it on the spot.
  const reading = currentReading(lane)

  if (!open && readsEmpty(reading)) return null

  const by = card.holderName ? `${card.holderName} (security)` : `Security ${card.cardNumber}`
  const cancelled = `Dibatalkan oleh ${by}.`

  if (!(await repository.endSession(lane, registrationId, row.phase, cancelled))) return null

  // A recording that stopped halfway may have left its hold here; undecided, it refuses every later weighing.
  const hold = await holdRepository.pendingOf(registrationId)

  if (hold?.kioskLane === lane)
    await holdRepository.decide(hold.id, {
      status: 'SENT_BACK',
      decidedVia: 'SECURITY_CARD',
      decidedBy: by,
      securityCardNumber: card.cardNumber,
    })

  const behind = await openBehind(
    lane,
    bridgeSides(row.step === 'SECOND' ? 'SECOND' : 'FIRST').entry,
  )

  const message = `${cancelled} ${behind.text}`

  await journeyService.record({
    registrationId: registrationId,
    event: 'WEIGHBRIDGE_RELEASED',
    source: 'KIOSK',
    actor: by,
    cardNumber: card.cardNumber,
    weighbridge: lane,
    message,
    detail: { phase: row.phase },
  })

  screen(lane, 'FAULT', {
    journeyId: registrationId,
    message,
    needsHelp: behind.needsHelp,
  })

  return result(true, lane, 'RELEASED', message, { registrationId: registrationId })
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

  const isEmpty = readsEmpty(reading)

  if (!isEmpty && !sameTruck)
    return result(
      false,
      lane,
      'IDLE',
      held?.cardNumber === cardNumber && held.phase === 'FAULT'
        ? 'Penimbangan sebelumnya gagal. Hubungi petugas timbang.'
        : reading.kg < -env.WB_ZERO_MAX_KG
          ? `Timbangan tidak di angka nol (${Math.round(reading.kg)} kg). Hubungi petugas timbang.`
          : reading.kg <= env.WB_ZERO_MAX_KG
            ? 'Timbangan belum stabil. Tunggu sebentar lalu tap lagi.'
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
    sameTruck && !isEmpty && held.tap1At ? held.tap1At : now,
  )

  if (!claimed)
    return result(
      false,
      lane,
      'IDLE',
      held && HOLD_PHASES.includes(held.phase) && held.cardNumber === cardNumber
        ? heldText(held)
        : held?.cardNumber === cardNumber && isRecording(held, now)
          ? 'Berat sedang direkam.'
          : BUSY,
    )

  const message = ENTRY_MESSAGE

  // The truck's data waits for the first kiosk tap.
  screen(lane, 'ENTRY_ALLOWED', {
    journeyId: registrationId,
    message,
    expiresAt: expiresAt.toISOString(),
  })

  return result(true, lane, 'ENTRY_ALLOWED', message, { registrationId })
}

/** First kiosk tap: checks the truck again and shows its data. Nothing is weighed yet. */
async function verify(
  lane: string,
  cardNumber: string,
  journeyId: string,
  reader: KioskReader,
  now: Date,
): Promise<LaneTapResult> {
  const checked = await check(lane, cardNumber)

  if (!checked.ok) {
    const failed = await repository.move(lane, cardNumber, 'ENTRY_ALLOWED', 'FAULT', {
      expiresAt: now,
      message: checked.result.message,
    })

    if (!failed) return endedMeanwhile(lane, journeyId)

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
    sameReader: reader === 'both',
    expiresAt: expiresAt.toISOString(),
  })

  return result(true, lane, 'TAP1_VERIFIED', message, { registrationId })
}

/** The lane was taken during a tap (the truck was cancelled): its screen stays and the exit stays closed. */
async function endedMeanwhile(lane: string, registrationId: string) {
  const row = await repository.lane(lane)

  return result(false, lane, 'RELEASED', row?.message ?? BUSY, { registrationId })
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
      : reading.kg > env.WB_MAX_CAPTURE_KG
        ? 'Berat melebihi batas timbangan. Hubungi petugas timbang.'
        : !reading.stable
          ? 'Berat belum stabil. Tunggu sebentar lalu tap lagi.'
          : null

  if (refusal || !reading) {
    if (!(await repository.move(lane, cardNumber, 'CAPTURED', 'TAP1_VERIFIED')))
      return endedMeanwhile(lane, session.registrationId)

    screen(lane, 'TAP1_VERIFIED', {
      journeyId: session.registrationId,
      truck: held?.truck,
      expiresAt: session.expiresAt.toISOString(),
      message: refusal ?? '',
      notice: refusal ?? undefined,
      sameReader: input.reader === 'both',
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
    const recorded = await repository.move(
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

    if (!recorded) return await endedMeanwhile(lane, session.registrationId)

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

    // Only a lane still committed opens the exit; a cancel in between has released it.
    if (!(await repository.move(lane, cardNumber, 'COMMITTED', 'EXIT_AUTHORIZED')))
      return await endedMeanwhile(lane, session.registrationId)

    const ahead = await openAhead(lane, bridgeSides(form.step).exit)

    const message = ahead.needsHelp
      ? `Berat tercatat. ${ahead.text}`
      : 'Berat tercatat. Silakan kembali ke kendaraan.'

    screen(lane, 'EXIT_AUTHORIZED', {
      ...committed,
      message,
      needsHelp: ahead.needsHelp,
    })

    return result(true, lane, 'EXIT_AUTHORIZED', message, {
      registrationId: session.registrationId,
      weighingNumber: saved.weighingNumber,
      command: ahead.command,
    })
  } catch (error) {
    if (error instanceof WeighingHeldError) {
      const message = kioskHoldMessage(error.hold)

      const holding = await repository.move(lane, cardNumber, 'CAPTURED', LIMIT_HOLD, {
        weightKg,
        expiresAt: null,
        message: message.slice(0, 500),
      })

      if (!holding) {
        // Nobody could decide this hold any more: it closes with the cancel, or as sent back by security.
        await holdRepository.reopen(error.hold.id, session.registrationId)

        await holdRepository.decide(error.hold.id, {
          status: 'SENT_BACK',
          decidedVia: 'SECURITY_CARD',
          decidedBy: 'Security',
        })

        return endedMeanwhile(lane, session.registrationId)
      }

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

    const failed = await repository.move(lane, cardNumber, 'CAPTURED', 'FAULT', {
      expiresAt: now,
      message: message.slice(0, 500),
    })

    if (!failed) return endedMeanwhile(lane, session.registrationId)

    screen(lane, 'FAULT', {
      journeyId: session.registrationId,
      truck: held?.truck,
      message,
    })

    return result(false, lane, 'FAULT', message, { registrationId: session.registrationId })
  }
}

/** After the manager's CCTV decision: frees the lane and tells the driver; false when the barrier did not open. */
async function afterCctvDecision(registrationId: string, decision: 'approve' | 'reject') {
  const approved = decision === 'approve'

  const decided = approved ? 'Disetujui manajer.' : 'Ditolak manajer.'

  const row = await repository.releaseHold(
    registrationId,
    approved ? 'EXIT_AUTHORIZED' : 'RELEASED',
    decided,
  )

  if (!row) return true

  const sides = bridgeSides(row.step === 'SECOND' ? 'SECOND' : 'FIRST')

  const barrier = approved
    ? await openAhead(row.lane, sides.exit)
    : await openBehind(row.lane, sides.entry)

  screen(row.lane, approved ? 'EXIT_AUTHORIZED' : 'FAULT', {
    journeyId: registrationId,
    weighingNumber: row.weighingNumber ?? undefined,
    weightKg: row.weightKg?.toString(),
    netKg: row.netKg?.toString() ?? null,
    message: `${decided} ${barrier.text}`,
    needsHelp: barrier.needsHelp,
  })

  return !barrier.needsHelp
}

/** The lane's screen from its row, for a kiosk that connects after a reload or a restart. */
async function savedScreen(lane: string): Promise<LaneScreenEvent> {
  const now = new Date()
  const row = await repository.lane(lane)

  if (row && HOLD_PHASES.includes(row.phase))
    return {
      laneId: lane,
      phase: 'FAULT',
      held: true,
      at: now.toISOString(),
      journeyId: row.registrationId ?? undefined,
      truck: await truckOfRow(row.registrationId),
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
    truck: entry ? undefined : await truckOfRow(row.registrationId),
    sameReader: await sameReaderOf(lane),
    expiresAt: row.expiresAt.toISOString(),
    message: entry ? ENTRY_MESSAGE : 'Tap kartu sekali lagi untuk menimbang.',
  }
}

/** The kiosk is always in Indonesian, also for messages it shares with the console. */
const forKiosk =
  <Args extends unknown[], Result>(work: (...args: Args) => Result) =>
  (...args: Args) =>
    inLanguage('id', () => work(...args))

export default {
  enter: forKiosk(enter),
  afterCctvDecision,

  /**
   * A kiosk tap of the card let in at the entry barrier (FR-048): the data reader shows the truck, then the
   * capture reader weighs it within WB_TAP2_TIMEOUT_SECONDS. One kiosk reader takes both taps.
   */
  tap: forKiosk(async (input: LaneTapInput): Promise<LaneTapResult> => {
    const { lane, cardNumber } = input
    const cancelled = await securityCancel(lane, cardNumber)

    if (cancelled) return cancelled

    const security = await holdService.securityTap(lane, cardNumber)

    if (security)
      return result(security.ok, lane, security.ok ? 'RELEASED' : 'IDLE', security.message, {
        registrationId: security.registrationId,
      })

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
          : verify(lane, cardNumber, row.registrationId, input.reader, now)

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
  }),

  /** What the kiosk shows on connect: the last event, or the lane's saved state after a restart. */
  screenOf: forKiosk(async (lane: string): Promise<LaneScreenEvent> => {
    const last = lastScreenOf(lane)

    if (last && (last.held || last.needsHelp || Date.now() - Date.parse(last.at) < SCREEN_FRESH_MS))
      return last

    const saved = await savedScreen(lane)
    const latest = lastScreenOf(lane)

    // A screen sent while the saved one was being read is newer than it.
    return latest && latest !== last ? latest : saved
  }),
}
