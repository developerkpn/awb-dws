import { Router } from 'express'
import { parseZodForMobile } from '../../lib/mobile-response'
import { requireMobileToken } from '../../middlewares/token-auth'
import {
  stationCodeParamSchema,
  stationConfigQuerySchema,
  stationVehiclesQuerySchema,
  supplierInfoQuerySchema,
  tankTonnageQuerySchema,
} from './station.schema'
import stationService from './station.service'
import type { MobileAuthenticatedRequest } from '../../types/tcs'

const router = Router()

router.get(
  '/:stationCode/vehicles',
  requireMobileToken,
  async (req: MobileAuthenticatedRequest, res) => {
    const { stationCode } = parseZodForMobile(stationCodeParamSchema, req.params)
    const query = parseZodForMobile(stationVehiclesQuerySchema, req.query)
    const showCompleted = query.show_completed === 'true' || query.show_completed === '1'

    const result = await stationService.listVehicles(
      req.mobileUser!,
      stationCode,
      query.commodity,
      showCompleted,
    )

    res.json({
      success: true,
      message: result.message,
      data: result.data,
    })
  },
)

router.get(
  '/:stationCode/config',
  requireMobileToken,
  async (req: MobileAuthenticatedRequest, res) => {
    const { stationCode } = parseZodForMobile(stationCodeParamSchema, req.params)
    const query = parseZodForMobile(stationConfigQuerySchema, req.query)

    const data = await stationService.getConfig(
      req.mobileUser!,
      stationCode,
      query.commodity,
      query.registration_id,
    )

    res.json({
      success: true,
      data,
    })
  },
)

router.get(
  '/:stationCode/tank-tonnage',
  requireMobileToken,
  async (req: MobileAuthenticatedRequest, res) => {
    const { stationCode } = parseZodForMobile(stationCodeParamSchema, req.params)
    const query = parseZodForMobile(tankTonnageQuerySchema, req.query)
    const data = await stationService.getTankTonnage(req.mobileUser!, stationCode, query)

    res.json({
      success: true,
      message: 'Tank tonnage retrieved',
      data,
    })
  },
)

router.get(
  '/:stationCode/supplier-info',
  requireMobileToken,
  async (req: MobileAuthenticatedRequest, res) => {
    const { stationCode } = parseZodForMobile(stationCodeParamSchema, req.params)
    const query = parseZodForMobile(supplierInfoQuerySchema, req.query)

    const data = await stationService.getSupplierInfo(
      req.mobileUser!,
      stationCode,
      query.commodity,
      query.ticket,
    )

    res.json({
      success: true,
      message: 'Supplier info retrieved',
      data,
    })
  },
)

export default router
