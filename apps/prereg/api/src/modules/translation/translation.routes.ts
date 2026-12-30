import { Router } from 'express'
import { z } from 'zod'
import { LANGUAGES } from '@awb/i18n'
import { success } from '@awb/server-core'
import service from './translation.service'

const router = Router()

const params = z.object({
  language: z.enum(LANGUAGES),
})

/** Open to everyone: the sign-in page needs its texts too. */
router.get('/:language', async (req, res) => {
  const { language } = params.parse(req.params)

  // The browser keeps the texts but asks every time whether they changed.
  res.setHeader('Cache-Control', 'no-cache')
  res.json(success(await service.of(language)))
})

export default router
