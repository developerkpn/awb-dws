import { Router } from 'express'
import adminRouter from '../modules/admin/admin.routes'
import authRouter from '../modules/auth/auth.routes'
import dashboardRouter from '../modules/dashboard/dashboard.routes'
import driverBlacklistRouter from '../modules/driver-blacklist/driver-blacklist.routes'
import journeyRouter from '../modules/journey/journey.routes'
import labLeaderRouter from '../modules/lab-leader/lab-leader.routes'
import managerRouter from '../modules/manager/manager.routes'
import mobileUpdateRouter from '../modules/mobile-update/mobile-update.routes'
import registrationRouter from '../modules/registration/registration.routes'
import stageRouter from '../modules/stage/stage.routes'
import stationRouter from '../modules/station/station.routes'
import syncRouter from '../modules/sync/sync.routes'
import tcsRouter from '../modules/tcs/tcs.routes'
import weighbridgeRouter from '../modules/weighbridge/weighbridge.routes'

const router = Router()

router.use('/journeys', journeyRouter)
router.use('/registration', registrationRouter)
router.use('/weighbridge', weighbridgeRouter)
router.use('/tcs', tcsRouter)
router.use('/sync', syncRouter)

router.use('/mobile', authRouter)
router.use('/dashboard', dashboardRouter)
router.use('/stations', stationRouter)
router.use('/', stageRouter)
router.use('/manager', driverBlacklistRouter)
router.use('/manager', managerRouter)
router.use('/lab-leader', labLeaderRouter)
router.use('/admin', adminRouter)
router.use('/mobile-update', mobileUpdateRouter)

export default router
