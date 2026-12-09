import { Router } from 'express'
import { parseZodForMobile } from '../../lib/mobile-response'
import { createRegistrationSchema } from './registration.schema'
import registrationService from './registration.service'
import type { MobileAuthenticatedRequest } from '../../types/tcs'

const router = Router()

router.post('/', async (req: MobileAuthenticatedRequest, res) => {
  const input = parseZodForMobile(createRegistrationSchema, req.body)
  const actor = req.mobileUser?.username ?? 'registration_operator'
  const data = await registrationService.registerVehicle(input, actor)

  res.status(201).json({
    success: true,
    message: 'Registration created successfully.',
    data,
  })
})

export default router
