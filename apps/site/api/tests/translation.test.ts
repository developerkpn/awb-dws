import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { siteTexts } from '@awb/i18n/texts/site'
import app from '../src/app'
import { prisma } from '../src/config/prisma'
import translations from '../src/modules/translation/translation.service'
import { createOperator, ORIGIN, resetOperators, signIn } from './helpers'

const PREFIX = 'translationtest_'

beforeAll(async () => {
  await resetOperators(PREFIX)
  await createOperator(`${PREFIX}operator`)
})

afterAll(async () => {
  await resetOperators(PREFIX)
  await prisma.$disconnect()
})

describe('translations', () => {
  it('gives every text of a language, without signing in', async () => {
    const id = await request(app).get('/api/translations/id')
    const en = await request(app).get('/api/translations/en')

    expect(id.status).toBe(200)
    expect(id.headers['cache-control']).toBe('no-cache')
    expect(id.body.data['ui.language']).toBe('Bahasa')
    expect(en.body.data['ui.language']).toBe('Language')
    expect(Object.keys(id.body.data).sort()).toEqual(Object.keys(siteTexts).sort())
    expect((await request(app).get('/api/translations/fr')).status).toBe(422)
  })

  it('keeps the texts in the database: edited rows stay, untouched rows follow the code', async () => {
    const row = (key: string, language = 'id') =>
      prisma.translation.findUniqueOrThrow({
        where: {
          key_language: {
            key,
            language,
          },
        },
      })

    const change = (key: string, data: { text?: string; defaultText?: string }) =>
      prisma.translation.update({
        where: {
          key_language: {
            key,
            language: 'id',
          },
        },
        data,
      })

    await translations.sync()
    expect(await prisma.translation.count()).toBe(Object.keys(siteTexts).length * 2)

    // One text edited in the database, one still with the wording of an older version of the code.
    await change('ui.language', { text: 'Bahasa layar' })

    await change('ui.change_language', {
      text: 'Teks lama',
      defaultText: 'Teks lama',
    })

    await prisma.translation.deleteMany({
      where: { key: 'nav.change_language' },
    })

    await translations.sync()

    expect((await row('ui.language')).text).toBe('Bahasa layar')
    expect((await row('ui.change_language')).text).toBe('Ubah bahasa')
    expect((await row('nav.change_language', 'en')).text).toBe('Change language')

    const shown = await request(app).get('/api/translations/id')

    expect(shown.body.data['ui.language']).toBe('Bahasa layar')

    await change('ui.language', { text: 'Bahasa' })
    await translations.sync()
  })

  it('answers in the language the web app names, and in English to everyone else', async () => {
    const login = (language?: string) => {
      const call = request(app).post('/api/auth/login').set('Origin', ORIGIN)

      return (language ? call.set('X-Language', language) : call).send({
        username: `${PREFIX}nobody`,
        password: 'wrong',
      })
    }

    expect((await login('id')).body.error).toBe('Nama pengguna atau kata sandi salah')
    expect((await login('en')).body.error).toBe('Invalid username or password')
    expect((await login()).body.error).toBe('Invalid username or password')
    expect((await login('fr')).body.error).toBe('Invalid username or password')

    const invalid = await request(app)
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .set('X-Language', 'id')
      .send({ username: '' })

    expect(invalid.status).toBe(422)
    expect(invalid.body.error).toBe('Isian belum benar')
    expect(invalid.body.details.username[0]).toBe(siteTexts['common.username_is_required']?.id)
    expect(invalid.body.details.password[0]).toMatch(/^Input tidak valid/)
  })

  it('remembers the language of an account, Indonesian until it is changed', async () => {
    const agent = await signIn(`${PREFIX}operator`)

    expect((await agent.get('/api/auth/me')).body.data.user.language).toBe('id')

    const change = (language: string) =>
      agent.patch('/api/auth/language').set('Origin', ORIGIN).send({ language })

    expect((await change('en')).status).toBe(204)
    expect((await agent.get('/api/auth/me')).body.data.user.language).toBe('en')
    expect((await change('fr')).status).toBe(422)

    const anonymous = await request(app)
      .patch('/api/auth/language')
      .set('Origin', ORIGIN)
      .send({ language: 'en' })

    expect(anonymous.status).toBe(401)
  })
})
