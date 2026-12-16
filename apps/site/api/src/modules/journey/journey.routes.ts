import { Router } from 'express'
import { success } from '@awb/server-core'
import { requireAuth } from '../../middlewares/auth'
import { journeyIdParam } from './journey.schema'
import journeyService from './journey.service'

const router = Router()

router.use(requireAuth)

/** Everything logged for a truck's visit, oldest first. */
router.get('/:id', async (req, res) => {
  const { id } = journeyIdParam.parse(req.params)

  res.json(success(await journeyService.log(id)))
})

export default router
