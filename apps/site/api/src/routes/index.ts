import { Router } from 'express'
import { sameOrigin } from '../middlewares/auth'
import adminRouter from '../modules/admin/admin.routes'
import authRouter, { mobileAuthRouter } from '../modules/auth/auth.routes'
import cctvRouter from '../modules/cctv/cctv.routes'
import dashboardRouter from '../modules/dashboard/dashboard.routes'
import driverBlacklistRouter from '../modules/driver-blacklist/driver-blacklist.routes'
import laneRouter from '../modules/weighbridge/lane.routes'
import gateRouter from '../modules/gate/gate.routes'
import journeyRouter from '../modules/journey/journey.routes'
import labLeaderRouter from '../modules/lab-leader/lab-leader.routes'
import managerRouter from '../modules/manager/manager.routes'
import masterRouter from '../modules/master/master.routes'
import mobileUpdateRouter from '../modules/mobile-update/mobile-update.routes'
import registrationRouter from '../modules/registration/registration.routes'
import reportRouter from '../modules/report/report.routes'
import stageRouter from '../modules/stage/stage.routes'
import stationRouter from '../modules/station/station.routes'
import syncRouter from '../modules/sync/sync.routes'
import tcsRouter from '../modules/tcs/tcs.routes'
import translationRouter from '../modules/translation/translation.routes'
import weighbridgeRouter from '../modules/weighbridge/weighbridge.routes'

const router = Router()

router.use('/translations', translationRouter)
router.use('/journeys', sameOrigin, journeyRouter)
// Mounted before /registrations, whose router requires the console cookie on every path.
router.use('/', stageRouter)
router.use('/auth', sameOrigin, authRouter)
router.use('/registrations', sameOrigin, registrationRouter)
router.use('/masters', sameOrigin, masterRouter)
router.use('/weighbridge', sameOrigin, weighbridgeRouter)
router.use('/reports', sameOrigin, reportRouter)
router.use('/tcs', tcsRouter)
router.use('/sync', syncRouter)
router.use('/gate', gateRouter)
router.use('/lanes', laneRouter)
router.use('/cctv', cctvRouter)

router.use('/mobile', mobileAuthRouter)
router.use('/dashboard', dashboardRouter)
router.use('/stations', stationRouter)
router.use('/manager', driverBlacklistRouter)
router.use('/manager', managerRouter)
router.use('/lab-leader', labLeaderRouter)
router.use('/admin', adminRouter)
router.use('/mobile-update', mobileUpdateRouter)

export default router
