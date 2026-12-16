import { prisma } from '../../config/prisma'
import type { JourneyEventInput } from '../../types/journey'

export default {
  registration(id: string) {
    return prisma.registration.findUnique({
      where: { id },
      select: {
        number: true,
        plateNumber: true,
        flowCode: true,
        stageCode: true,
      },
    })
  },
  async record(input: JourneyEventInput) {
    const [registration, user] = await Promise.all([
      this.registration(input.registrationId),
      input.doneBy && !input.actor
        ? prisma.user.findUnique({
            where: { id: input.doneBy },
            select: { username: true },
          })
        : null,
    ])

    return prisma.journeyEvent.create({
      data: {
        registrationId: input.registrationId,
        registrationNumber: registration?.number ?? null,
        plateNumber: registration?.plateNumber ?? null,
        event: input.event,
        source: input.source,
        flowCode: registration?.flowCode ?? null,
        // Only an event that moved the truck keeps the stage it left.
        fromStageCode:
          input.fromStageCode && input.fromStageCode !== registration?.stageCode
            ? input.fromStageCode
            : null,
        stageCode: registration?.stageCode ?? null,
        doneBy: input.doneBy ?? null,
        actor: (input.actor ?? user?.username)?.slice(0, 100) ?? null,
        cardNumber: input.cardNumber ?? null,
        weighbridge: input.weighbridge ?? null,
        weightKg: input.weightKg ?? null,
        message: input.message?.slice(0, 500) ?? null,
        detail: input.detail === undefined ? null : JSON.stringify(input.detail),
      },
      select: { id: true },
    })
  },
  events(registrationId: string) {
    return prisma.journeyEvent.findMany({
      where: { registrationId },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    })
  },
}
