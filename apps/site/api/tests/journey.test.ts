import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type TestAgent from 'supertest/lib/agent'
import app from '../src/app'
import journeyService from '../src/modules/journey/journey.service'
import { prisma } from '../src/config/prisma'
import { createOperator, ORIGIN, resetOperators, signIn } from './helpers'

describe('journey log', () => {
  let agent: TestAgent

  beforeAll(async () => {
    await resetOperators('jrntest_')
    await createOperator('jrntest_operator')
    agent = await signIn('jrntest_operator')
  })

  afterAll(() => resetOperators('jrntest_'))

  it('needs a console session', async () => {
    expect((await request(app).get(`/api/journeys/${randomUUID()}`)).status).toBe(401)
  })

  it('answers 404 for a truck with no log and 422 for an id that is not a UUID', async () => {
    const unknown = await agent.get(`/api/journeys/${randomUUID()}`).set('Origin', ORIGIN)

    expect(unknown.status).toBe(404)
    expect(unknown.body).toEqual({ error: 'Journey not found' })

    const invalid = await agent.get('/api/journeys/not-a-uuid').set('Origin', ORIGIN)

    expect(invalid.status).toBe(422)
    expect(invalid.body.details).toHaveProperty('id')
  })

  it('keeps the events of a truck whose registration is gone', async () => {
    const registrationId = randomUUID()

    await journeyService.record({
      registrationId,
      event: 'TAP',
      source: 'CONTROLLER',
      actor: '10.0.0.5',
      cardNumber: '7800009999',
      weighbridge: 'WB1',
      message: 'Tap recorded; barrier opened.',
      detail: { outcome: 'opened' },
    })

    const res = await agent.get(`/api/journeys/${registrationId}`).set('Origin', ORIGIN)

    expect(res.status).toBe(200)

    expect(res.body.data).toMatchObject({
      registrationId,
      registrationNumber: null,
      events: [
        {
          event: 'TAP',
          source: 'CONTROLLER',
          actor: '10.0.0.5',
          cardNumber: '7800009999',
          weighbridge: 'WB1',
          detail: { outcome: 'opened' },
        },
      ],
    })

    await prisma.journeyEvent.deleteMany({
      where: { registrationId },
    })
  })
})
