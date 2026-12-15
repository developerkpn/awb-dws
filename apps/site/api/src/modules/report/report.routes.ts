import { Router } from 'express'
import { success } from '@awb/server-core'
import {
  driverBlacklistReportQuery,
  goodsReportQuery,
  la1ReportQuery,
  outstandingDoLookupQuery,
  outstandingDoReportQuery,
  qcReportQuery,
  weighingListReportQuery,
} from '@awb/contracts'
import { currentOperator, requireAuth } from '../../middlewares/auth'
import service from './report.service'

const router = Router()

router.use(requireAuth)

router.get('/weighing-list', async (req, res) => {
  res.json(
    success(
      await service.weighingList(
        weighingListReportQuery.parse(req.query),
        currentOperator(req).name,
      ),
    ),
  )
})

router.get('/la1', async (req, res) => {
  res.json(success(await service.la1(la1ReportQuery.parse(req.query), currentOperator(req).name)))
})

router.get('/goods', async (req, res) => {
  res.json(
    success(await service.goods(goodsReportQuery.parse(req.query), currentOperator(req).name)),
  )
})

router.get('/outstanding-do/dos', async (req, res) => {
  res.json(success(await service.outstandingDoLookup(outstandingDoLookupQuery.parse(req.query))))
})

router.get('/outstanding-do', async (req, res) => {
  res.json(
    success(
      await service.outstandingDo(
        outstandingDoReportQuery.parse(req.query),
        currentOperator(req).name,
      ),
    ),
  )
})

router.get('/qc', async (req, res) => {
  res.json(success(await service.qc(qcReportQuery.parse(req.query), currentOperator(req).name)))
})

router.get('/driver-blacklist/locations', async (_req, res) => {
  res.json(success(await service.driverBlacklistLocations()))
})

router.get('/driver-blacklist', async (req, res) => {
  res.json(
    success(
      await service.driverBlacklist(
        driverBlacklistReportQuery.parse(req.query),
        currentOperator(req).name,
      ),
    ),
  )
})

router.get('/q-standards', async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined

  res.json(success(await service.qStandards(search)))
})

export default router
