import { t } from '@awb/i18n'
import type { WeighingSaved, WeighingStep } from '@awb/contracts'
import { CustomError } from '@awb/server-core'
import { bridgeSides } from '../../config/controllers'
import { publishScreen } from '../../realtime/lane-hub'
import gateRepository from '../gate/gate.repository'
import journeyService from '../journey/journey.service'
import holdRepository from './hold.repository'
import laneRepository, { CCTV_HOLD, LIMIT_HOLD } from './lane.repository'
import { openAhead, openBehind } from './lane.barrier'
import weighbridge, { trucksOnWeighbridges } from './weighbridge.service'
import type { ManagerDecision, WeighingHoldRow } from '../../types/weighing'

const kgText = (value: { toString(): string } | null) =>
  value === null ? '—' : Number(value.toString()).toLocaleString('id-ID')

/** What the kiosk shows while a weight is held. */
export function kioskHoldMessage(hold: WeighingHoldRow) {
  const range = `${kgText(hold.limitMinKg)}–${kgText(hold.limitMaxKg)} kg`

  const what =
    hold.reason === 'OVER_TARE'
      ? `Over tare: tara ${kgText(hold.checkedKg)} kg di luar batas ${range}.`
      : `Muatan ${kgText(hold.checkedKg)} kg melebihi batas DO ${kgText(hold.limitMaxKg)} kg.`

  if (hold.managerCheckId)
    return `${what} Tunggu persetujuan manajer, atau security tap kartu agar truk mundur dan timbang ulang.`

  return hold.reason === 'OVER_DO'
    ? `${what} Panggil security untuk tap kartu; truk mundur, kurangi muatan, lalu timbang ulang.`
    : `${what} Panggil security untuk tap kartu agar truk mundur dan timbang ulang.`
}

function recordDecision(
  hold: WeighingHoldRow,
  status: string,
  source: 'MOBILE' | 'KIOSK',
  by: string,
  extra: { notes?: string | null; cardNumber?: string; weighingNumber?: string } = {},
) {
  return journeyService.record({
    registrationId: hold.registrationId,
    event: 'HOLD_DECIDED',
    source,
    actor: by,
    cardNumber: extra.cardNumber ?? null,
    weighbridge: hold.weighbridge,
    weightKg: hold.weightKg,
    message: extra.notes ?? null,
    detail: {
      holdId: hold.id,
      reason: hold.reason,
      status,
      weighingNumber: extra.weighingNumber ?? null,
    },
  })
}

/** A sent-back or rejected truck backs off the way it came; its lane or tap lock lets go of the bridge. */
async function backOff(hold: WeighingHoldRow, decision: string, by: string) {
  const behind = () => openBehind(hold.weighbridge, bridgeSides(hold.step as WeighingStep).entry)

  if (hold.kioskLane) {
    await laneRepository.releaseHold(hold.registrationId, 'RELEASED', decision, LIMIT_HOLD)

    const { text, needsHelp } = await behind()
    const message = `${decision} ${text}`

    publishScreen({
      laneId: hold.kioskLane,
      phase: 'FAULT',
      journeyId: hold.registrationId,
      message,
      needsHelp,
      at: new Date().toISOString(),
    })

    return {
      message,
      needsHelp,
    }
  } else {
    const truck = (await trucksOnWeighbridges()).find(
      (row) => row.registrationId === hold.registrationId && row.tapId,
    )

    if (truck?.tapId) await gateRepository.releaseTap(truck.tapId, by, decision.slice(0, 500))

    const { text, needsHelp } = await behind()

    return {
      message: `${decision} ${text}`,
      needsHelp,
    }
  }
}

/** An approved weight at the kiosk: the lane moves on as after a normal capture. */
async function afterApproval(hold: WeighingHoldRow, saved: WeighingSaved) {
  if (!hold.kioskLane) return

  const weighed = {
    journeyId: hold.registrationId,
    weighingNumber: saved.weighingNumber,
    weightKg: hold.weightKg.toString(),
    netKg: saved.netKg,
  }

  if (saved.cctvMessage) {
    const held = await laneRepository.releaseHold(
      hold.registrationId,
      CCTV_HOLD,
      saved.cctvMessage.slice(0, 500),
      LIMIT_HOLD,
      {
        weighingNumber: saved.weighingNumber,
        expiresAt: null,
      },
    )

    if (!held && (await laneRepository.hasEnded(hold.registrationId))) return

    publishScreen({
      laneId: hold.kioskLane,
      phase: 'FAULT',
      held: true,
      message: saved.cctvMessage,
      at: new Date().toISOString(),
      ...weighed,
    })

    return
  }

  const released = await laneRepository.releaseHold(
    hold.registrationId,
    'EXIT_AUTHORIZED',
    'Disetujui manajer.',
    LIMIT_HOLD,
    { weighingNumber: saved.weighingNumber },
  )

  // Cancelled while the approval was saving: the cancel already sends the truck back.
  if (!released && (await laneRepository.hasEnded(hold.registrationId))) return

  const ahead = await openAhead(hold.weighbridge, bridgeSides(hold.step as WeighingStep).exit)

  publishScreen({
    laneId: hold.kioskLane,
    phase: 'EXIT_AUTHORIZED',
    message: `Disetujui manajer. ${ahead.text}`,
    needsHelp: ahead.needsHelp,
    at: new Date().toISOString(),
    ...weighed,
  })
}

export default {
  ofManagerCheck: (managerCheckId: string) => holdRepository.ofManagerCheck(managerCheckId),

  /**
   * A manager's decision in the manager app: approve saves the held weight; send back lets the truck
   * back off to weigh again; reject ends the truck here.
   */
  async decideByManager(
    hold: WeighingHoldRow,
    decision: ManagerDecision,
    by: string,
    notes?: string | null,
  ) {
    const status =
      decision === 'approve' ? 'APPROVED' : decision === 'send_back' ? 'SENT_BACK' : 'REJECTED'

    const decided = await holdRepository.decide(hold.id, {
      status,
      decidedVia: 'MANAGER',
      decidedBy: by,
      notes: notes?.trim() || null,
    })

    if (!decided) throw new CustomError('This held weight was already decided.', 422)

    if (decision === 'approve') {
      let saved: WeighingSaved

      try {
        saved = await weighbridge.firstFromHold(hold)
      } catch (error) {
        await holdRepository.reopen(hold.id, hold.registrationId)
        throw error
      }

      await holdRepository.setWeighingNumber(hold.id, saved.weighingNumber)

      await recordDecision(hold, status, 'MOBILE', by, {
        notes,
        weighingNumber: saved.weighingNumber,
      })

      await afterApproval(hold, saved)

      return {
        message: `Approved: ${saved.weighingNumber} is saved, marked over tare.`,
        status: 'ACTIVE',
        stageCode: saved.stageCode,
      }
    }

    if (
      decision === 'reject' &&
      !(await holdRepository.rejectRegistration(hold.registrationId, by))
    ) {
      await holdRepository.reopen(hold.id, hold.registrationId)
      throw new CustomError(t('weighbridge.this_truck_was_already_cancelled'), 409)
    }

    await recordDecision(hold, status, 'MOBILE', by, { notes })

    const { needsHelp } = await backOff(
      hold,
      decision === 'reject' ? 'Ditolak manajer.' : 'Dikembalikan manajer untuk timbang ulang.',
      by,
    )

    return {
      message: `${
        decision === 'reject'
          ? 'Rejected: the truck backs off the weighbridge and its trip ends.'
          : 'Sent back: the truck backs off the weighbridge and weighs again.'
      }${needsHelp ? ' The barrier behind it did not open: open it by hand.' : ''}`,
      status: decision === 'reject' ? 'REJECTED' : 'ACTIVE',
      stageCode: hold.step === 'FIRST' ? 'wb_in' : 'wb_out',
    }
  },

  /**
   * A security card at a kiosk: it only sends back the weight this lane holds, opening the barrier
   * behind the truck. Null when the card is no security card.
   */
  async securityTap(lane: string, cardNumber: string) {
    const card = await holdRepository.securityCard(cardNumber)

    if (!card) return null

    const row = await laneRepository.lane(lane)
    const hold = row?.registrationId ? await holdRepository.pendingOf(row.registrationId) : null

    if (row?.phase !== LIMIT_HOLD || hold?.kioskLane !== lane)
      return {
        ok: false,
        message:
          'Kartu security hanya berlaku saat ada truk di timbangan ini: sebelum berat tercatat atau saat ditahan.',
      }

    const by = card.holderName ? `${card.holderName} (security)` : `Security ${card.cardNumber}`

    const decided = await holdRepository.decide(hold.id, {
      status: 'SENT_BACK',
      decidedVia: 'SECURITY_CARD',
      decidedBy: by,
      securityCardNumber: card.cardNumber,
    })

    if (!decided)
      return {
        ok: false,
        message: 'Timbangan ini sudah diputuskan.',
      }

    await recordDecision(hold, 'SENT_BACK', 'KIOSK', by, { cardNumber: card.cardNumber })

    const { message } = await backOff(hold, `Dikembalikan oleh ${by} untuk timbang ulang.`, by)

    return {
      ok: true,
      message,
      registrationId: hold.registrationId,
    }
  },
}
