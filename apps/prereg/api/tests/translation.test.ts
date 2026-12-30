import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { preregTexts } from '@awb/i18n/texts/prereg'
import app from '../src/app'
import { prisma } from '../src/config/prisma'
import translations from '../src/modules/translation/translation.service'
import { cookieFrom, createTestUser, login, origin } from './helpers'

afterAll(() => prisma.$disconnect())

describe('translations', () => {
  it('gives every text of a language, without signing in', async () => {
    const id = await request(app).get('/api/translations/id')
    const en = await request(app).get('/api/translations/en')

    expect(id.status).toBe(200)
    expect(id.headers['cache-control']).toBe('no-cache')
    expect(id.body.data['ui.language']).toBe('Bahasa')
    expect(en.body.data['ui.language']).toBe('Language')
    expect(Object.keys(id.body.data).sort()).toEqual(Object.keys(preregTexts).sort())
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
    expect(await prisma.translation.count()).toBe(Object.keys(preregTexts).length * 2)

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
    const wrongLogin = (language?: string) => {
      const call = request(app).post('/api/auth/login').set('Origin', origin)

      return (language ? call.set('X-Language', language) : call).send({
        username: 'translation_nobody',
        password: 'Wrong-Password-123!',
      })
    }

    expect((await wrongLogin('id')).body.error).toBe('Nama pengguna atau kata sandi salah')
    expect((await wrongLogin('en')).body.error).toBe('Invalid username or password')
    expect((await wrongLogin()).body.error).toBe('Invalid username or password')
  })

  it('remembers the language of an account, Indonesian until it is changed', async () => {
    const user = await createTestUser('LOGISTIC')
    const cookie = cookieFrom(await login(user.username))

    const language = async () =>
      (await request(app).get('/api/auth/me').set('Cookie', cookie)).body.data.user.language

    expect(await language()).toBe('id')

    const changed = await request(app)
      .patch('/api/auth/language')
      .set('Origin', origin)
      .set('Cookie', cookie)
      .send({ language: 'en' })

    expect(changed.status).toBe(204)
    expect(await language()).toBe('en')
  })
})
