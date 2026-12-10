import app from './app'
import { env } from './config/env'
import { loadControllers } from './config/controllers'
import { prisma } from './config/prisma'
import { startControllers } from './devices'
import { gateHandlers } from './modules/gate/gate.service'
import { startMasterPullWorker, stopMasterPullWorker } from './jobs/master-pull.worker'
import { startSyncWorker, stopSyncWorker } from './jobs/sync.worker'

const server = app.listen(env.PORT, env.HOST, () => {
  console.log(`site-api listening on :${env.PORT} (site ${env.SITE_ID})`)
})

if (env.SYNC_ENABLED !== 'false' && env.NODE_ENV !== 'test') {
  startSyncWorker()
}

if (env.MASTER_PULL_ENABLED === 'true' && env.NODE_ENV !== 'test') {
  startMasterPullWorker()
}

let stopControllers = () => {}

// Off by default: a controller accepts one client, so connecting would cut off the service already using it.
if (env.CONTROLLERS_ENABLED === 'true' && env.NODE_ENV !== 'test') {
  loadControllers()
    .then((controllers) => {
      stopControllers = startControllers(controllers, gateHandlers)
      console.log(`controllers: ${controllers.length} active rows in mst_controller`)
    })
    .catch((err: unknown) => console.error('controllers not started', err))
}

const shutdown = () => {
  stopSyncWorker()
  stopMasterPullWorker()
  stopControllers()

  server.close(() => {
    void prisma.$disconnect().finally(() => process.exit(0))
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
