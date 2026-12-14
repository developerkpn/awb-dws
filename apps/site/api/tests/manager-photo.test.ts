import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import app from '../src/app'
import { prisma } from '../src/config/prisma'
import { isValidPhotoSignature, signedPhotoUrl } from '../src/lib/photo-url'
import {
  createOperator,
  DRIVER_PHOTO,
  ORIGIN,
  resetOperators,
  seedSapMasters,
  signIn,
} from './helpers'

const BASE = 'http://plant.local'
const pathOf = (url: string) => url.slice(BASE.length)

describe('stage photo links', () => {
  let photoId: string

  beforeAll(async () => {
    await resetOperators('phototest_')
    await prisma.registration.deleteMany({})
    await seedSapMasters()
    await createOperator('phototest_operator')

    const agent = await signIn('phototest_operator')

    const res = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send({
        cardNumber: '7700000101',
        driverPhoto: DRIVER_PHOTO,
        weighingType: '2X',
        plateNumber: 'B 9005 SDC',
        transporterCode: 'BMS',
        licenseNumber: '000815290110',
        driverName: 'AGIL HASAN',
        destinations: [{ code: 'REF' }],
        hasOtherPartyWeight: false,
        dos: [
          {
            transactionCode: 'BEL',
            doNumber: 'SK01II02-00139',
            deductions: [
              {
                code: 'SMP',
                deductionKg: '100',
              },
            ],
          },
        ],
        qualities: [
          {
            code: 'FFA',
            estateValue: '4.25',
          },
        ],
      })

    expect(res.status).toBe(201)

    const registration = await prisma.registration.findUniqueOrThrow({
      where: { id: res.body.data.id },
    })

    const photo = await prisma.stagePhoto.create({
      data: {
        registrationId: registration.id,
        flowCode: registration.flowCode,
        stageCode: registration.stageCode,
        photoData: DRIVER_PHOTO,
      },
    })

    photoId = photo.id
  })

  afterAll(() => resetOperators('phototest_'))

  it('signs an absolute URL that expires', () => {
    const now = Date.now()
    const url = new URL(signedPhotoUrl(BASE, photoId, now))
    const exp = Number(url.searchParams.get('exp'))
    const sig = url.searchParams.get('sig') ?? ''

    expect(url.origin).toBe(BASE)
    expect(isValidPhotoSignature(photoId, exp, sig, now)).toBe(true)
    expect(isValidPhotoSignature(photoId, exp, `${sig}x`, now)).toBe(false)
    expect(isValidPhotoSignature(photoId, exp, sig, (exp + 1) * 1000)).toBe(false)
  })

  it('serves the image for a signed link without a token', async () => {
    const res = await request(app).get(pathOf(signedPhotoUrl(BASE, photoId)))

    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toContain('image/jpeg')
    expect(res.body).toBeInstanceOf(Buffer)
    expect(res.body.length).toBeGreaterThan(100)
  })

  it('refuses a link with a wrong signature or for another photo', async () => {
    const url = signedPhotoUrl(BASE, photoId)
    const tampered = pathOf(url).replace(/sig=[^&]+/, 'sig=forged')
    const otherId = '0190a0b0-0000-7000-8000-000000000000'
    const other = pathOf(url).replace(photoId, otherId)

    expect((await request(app).get(tampered)).status).toBe(403)
    expect((await request(app).get(other)).status).toBe(403)
  })
})
