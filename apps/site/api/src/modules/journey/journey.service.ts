import type { JourneyEvent, JourneyEventCode, JourneyEventSource, JourneyLog } from '@awb/contracts'
import { NotFoundError } from '@awb/server-core'
import type { JourneyEventInput, JourneyEventRow } from '../../types/journey'
import repository from './journey.repository'

function present(row: JourneyEventRow): JourneyEvent {
  return {
    id: row.id,
    event: row.event as JourneyEventCode,
    source: row.source as JourneyEventSource,
    occurredAt: row.occurredAt.toISOString(),
    flowCode: row.flowCode,
    fromStageCode: row.fromStageCode,
    stageCode: row.stageCode,
    doneBy: row.doneBy,
    actor: row.actor,
    cardNumber: row.cardNumber,
    weighbridge: row.weighbridge,
    weightKg: row.weightKg?.toString() ?? null,
    message: row.message,
    detail: row.detail === null ? null : JSON.parse(row.detail),
  }
}

/** Logs an event after the action it describes; a failed write is reported, never thrown at the action. */
async function record(input: JourneyEventInput) {
  try {
    await repository.record(input)
  } catch (error) {
    console.error(`journey event ${input.event} of ${input.registrationId} not saved`, error)
  }
}

export default {
  record,
  /** Runs an action, then logs it with the stage it moved the truck from; nothing is logged if it fails. */
  async around<T>(input: JourneyEventInput, run: () => Promise<T>): Promise<T> {
    const before = await repository.registration(input.registrationId).catch(() => null)
    const result = await run()

    await record({
      ...input,
      fromStageCode: before?.stageCode ?? null,
    })

    return result
  },
  async log(registrationId: string): Promise<JourneyLog> {
    const [registration, events] = await Promise.all([
      repository.registration(registrationId),
      repository.events(registrationId),
    ])

    if (!registration && !events.length) throw new NotFoundError('Journey not found')

    return {
      registrationId,
      registrationNumber: registration?.number ?? events[0]?.registrationNumber ?? null,
      plateNumber: registration?.plateNumber ?? events[0]?.plateNumber ?? null,
      events: events.map(present),
    }
  },
}
