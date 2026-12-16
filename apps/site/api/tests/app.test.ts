import request from 'supertest'
import { describe, expect, it } from 'vitest'
import app from '../src/app'

describe('site-api', () => {
  it('reports health', async () => {
    const res = await request(app).get('/health')

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)

    expect(res.body.data).toMatchObject({
      service: 'site-api',
      controllers: {},
    })
  })
})
