// One-shot copy of the TCS masters (roles, accounts, stage config, tanks, controllers, cards) from VCF.
// VCF_DATABASE_URL=... npm run tcs:backfill -w @awb/site-api -- [--export=vcf.json | --import=vcf.json]
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sql from 'mssql'
import { z } from 'zod'
import { prisma } from '../src/config/prisma'
import { parseSqlServerUrl } from '../src/lib/sqlserver-url'

type Row = Record<string, unknown>
type VcfData = Record<keyof typeof QUERIES, Row[]>

const TRANSACTIONS = ['BEL', 'JUL', 'LSK', 'LSM'] as const

const QUERIES = {
  roles: `SELECT role_name, description, is_active FROM mst_roles`,
  users: `SELECT user_id, username, password, name, is_active FROM mst_users`,
  userRoles: `SELECT ur.user_id, r.role_name FROM mst_user_roles ur JOIN mst_roles r ON r.role_id = ur.role_id`,
  stages: `SELECT f.transaction_type, c.code AS commodity_code, s.stage_code, CAST(s.config AS nvarchar(max)) AS config
    FROM mst_flow_stages s
    JOIN mst_flows f ON f.flow_id = s.flow_id
    JOIN mst_commodities c ON c.commodity_id = f.commodity_id
    WHERE f.is_active = 1`,
  tanks: `SELECT tank_id, tank_no, commodity_type, is_active FROM mst_tanks`,
  holes: `SELECT tank_id, hole_no, is_active FROM mst_holes`,
  controllers: `SELECT controller_ip, controller_port, usage, wb_side, pc_ip, cctv_stream_port, sensor_qty,
      CAST(gate_config AS nvarchar(max)) AS gate_config, is_active
    FROM mst_controllers`,
  cards: `SELECT card_no, status, is_active, is_bypass_card FROM mst_rfid_cards`,
}

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)

const text = (value: unknown) => (value === null || value === undefined ? '' : String(value).trim())

const isOn = (value: unknown) => value === true || value === 1 || value === '1'

/** The role names VCF shows the user, so the Android app reads the same labels. */
function roleLabel(name: string): string {
  if (name === 'logistic_ho') return 'Logistic HO'

  if (name === 'ho_manager') return 'HO Manager'

  return name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

/** Same JSON written two ways counts as one config. */
function canonical(raw: unknown): string | null {
  const value = text(raw)

  if (!value) return null

  try {
    return JSON.stringify(JSON.parse(value))
  } catch {
    return value
  }
}

async function exportVcf(file: string) {
  const url = z.string().startsWith('sqlserver://').parse(process.env.VCF_DATABASE_URL)
  const parsed = parseSqlServerUrl(url)

  const pool = await new sql.ConnectionPool({
    ...parsed,
    requestTimeout: 120_000,
    options: {
      ...parsed.options,
      readOnlyIntent: true,
      appName: 'awb-dws-tcs-backfill',
    },
  } as sql.config).connect()

  try {
    const data = {} as VcfData

    for (const [name, query] of Object.entries(QUERIES)) {
      data[name as keyof VcfData] = (await pool.request().query<Row>(query)).recordset
    }

    await writeFile(file, JSON.stringify(data))

    console.log(
      `exported to ${file}:`,
      Object.entries(data)
        .map(([name, rows]) => `${name} ${rows.length}`)
        .join(', '),
    )
  } finally {
    await pool.close()
  }
}

async function importRoles(data: VcfData) {
  const roleIds = new Map<string, string>()

  for (const row of data.roles) {
    const code = text(row.role_name)

    if (!code || !isOn(row.is_active)) continue

    const role = await prisma.role.upsert({
      where: { code },
      create: {
        code,
        label: roleLabel(code),
        description: text(row.description) || null,
      },
      update: {
        label: roleLabel(code),
        description: text(row.description) || null,
      },
    })

    roleIds.set(code, role.id)
  }

  return roleIds
}

/** New accounts keep their VCF password ($2y$ is the same bcrypt as $2b$); existing accounts keep theirs. */
async function importUsers(data: VcfData, roleIds: Map<string, string>) {
  const userIds = new Map<string, string>()
  const skipped: string[] = []
  let created = 0

  for (const row of data.users) {
    const username = text(row.username)
    const hash = text(row.password).replace(/^\$2y\$/, '$2b$')

    if (!username) continue

    const existing = await prisma.user.findUnique({
      where: { username },
    })

    // Only accounts this import made (role TCS) get VCF roles; a console account with the same name is left alone.
    if (existing) {
      if (existing.role === 'TCS') userIds.set(text(row.user_id), existing.id)
      else skipped.push(username)

      continue
    }

    if (!/^\$2[ab]\$/.test(hash) || hash.length > 100) continue

    const user = await prisma.user.create({
      data: {
        username,
        name: text(row.name) || username,
        passwordHash: hash,
        role: 'TCS',
        isActive: isOn(row.is_active),
      },
    })

    userIds.set(text(row.user_id), user.id)
    created++
  }

  const links = data.userRoles.flatMap((row) => {
    const userId = userIds.get(text(row.user_id))
    const roleId = roleIds.get(text(row.role_name))

    return userId && roleId
      ? [
          {
            userId,
            roleId,
          },
        ]
      : []
  })

  const known = new Set(
    (
      await prisma.userRole.findMany({
        select: {
          userId: true,
          roleId: true,
        },
      })
    ).map((l) => `${l.userId}:${l.roleId}`),
  )

  const fresh = links.filter((l) => !known.has(`${l.userId}:${l.roleId}`))

  if (fresh.length) await prisma.userRole.createMany({ data: fresh })

  return {
    created,
    roles: fresh.length,
    skipped,
  }
}

/**
 * Plant flows are per transaction; VCF has one per commodity. The most common VCF config becomes the
 * transaction flow's config; a plant commodity whose config differs gets its own flow `<T>-<commodity>` and flow rule.
 */
async function importStageConfig(data: VcfData) {
  const summary: string[] = []

  const plantCommodities = new Set(
    (
      await prisma.commodity.findMany({
        select: { code: true },
      })
    ).map((c) => c.code),
  )

  for (const transaction of TRANSACTIONS) {
    const base = await prisma.flowStage.findMany({
      where: { flowCode: transaction },
      orderBy: { stepOrder: 'asc' },
    })

    if (!base.length) continue

    const rows = data.stages.filter((r) => text(r.transaction_type) === transaction)
    const commodities = [...new Set(rows.map((r) => text(r.commodity_code)))]

    const configOf = (commodity: string, stageCode: string) =>
      canonical(
        rows.find((r) => text(r.commodity_code) === commodity && text(r.stage_code) === stageCode)
          ?.config,
      )

    const defaults = new Map<string, string | null>()

    for (const stage of base) {
      const counts = new Map<string | null, number>()

      for (const commodity of commodities) {
        const config = configOf(commodity, stage.stageCode)

        counts.set(config, (counts.get(config) ?? 0) + 1)
      }

      const [top] = [...counts].sort((a, b) => b[1] - a[1])

      defaults.set(stage.stageCode, top?.[0] ?? null)

      await prisma.flowStage.update({
        where: {
          flowCode_stageCode: {
            flowCode: transaction,
            stageCode: stage.stageCode,
          },
        },
        data: {
          config: top?.[0] ?? null,
        },
      })
    }

    for (const commodity of commodities) {
      const differs = base.some(
        (stage) => configOf(commodity, stage.stageCode) !== defaults.get(stage.stageCode),
      )

      if (!differs || !plantCommodities.has(commodity)) continue

      const flowCode = `${transaction}-${commodity}`.slice(0, 20)

      const flow = await prisma.flow.findUniqueOrThrow({
        where: { code: transaction },
      })

      await prisma.flow.upsert({
        where: { code: flowCode },
        create: {
          code: flowCode,
          name: `${flow.name} ${commodity}`,
          isCyclic: flow.isCyclic,
        },
        update: {},
      })

      for (const stage of base) {
        const { createdAt: _c, updatedAt: _u, flowCode: _f, ...columns } = stage
        const config = configOf(commodity, stage.stageCode) ?? defaults.get(stage.stageCode) ?? null

        await prisma.flowStage.upsert({
          where: {
            flowCode_stageCode: {
              flowCode,
              stageCode: stage.stageCode,
            },
          },
          create: {
            ...columns,
            flowCode,
            config,
          },
          update: { config },
        })
      }

      await prisma.flowRule.upsert({
        where: {
          transactionCode_commodityCode: {
            transactionCode: transaction,
            commodityCode: commodity,
          },
        },
        create: {
          transactionCode: transaction,
          commodityCode: commodity,
          flowCode,
        },
        update: { flowCode },
      })

      summary.push(flowCode)
    }
  }

  return summary
}

async function importTanks(data: VcfData) {
  const tankIds = new Map<string, string>()

  for (const row of data.tanks) {
    const tankNo = text(row.tank_no)

    if (!tankNo) continue

    const values = {
      commodityCode: text(row.commodity_type).toUpperCase() || null,
      isActive: isOn(row.is_active),
    }

    const tank = await prisma.tank.upsert({
      where: { tankNo },
      create: {
        tankNo,
        ...values,
      },
      update: values,
    })

    tankIds.set(text(row.tank_id), tank.id)
  }

  let holes = 0

  for (const row of data.holes) {
    const tankId = tankIds.get(text(row.tank_id))
    const holeNo = text(row.hole_no)

    if (!tankId || !holeNo) continue

    await prisma.hole.upsert({
      where: {
        tankId_holeNo: {
          tankId,
          holeNo,
        },
      },
      create: {
        tankId,
        holeNo,
        isActive: isOn(row.is_active),
      },
      update: {
        isActive: isOn(row.is_active),
      },
    })

    holes++
  }

  return {
    tanks: tankIds.size,
    holes,
  }
}

/** CCTV logins stay in VCF; a WB controller is one whose usage starts with WB or that has a WB PC, as in VCF. */
async function importControllers(data: VcfData) {
  let count = 0

  for (const row of data.controllers) {
    const controllerIp = text(row.controller_ip)

    if (!controllerIp) continue

    const usage = text(row.usage).toUpperCase() || null
    const wbSide = text(row.wb_side).toLowerCase() || null
    const controllerPort = Number(row.controller_port) || 50001

    const values = {
      pcIp: text(row.pc_ip) || null,
      cctvStreamPort: row.cctv_stream_port === null ? null : Number(row.cctv_stream_port),
      isWbController: Boolean(usage?.startsWith('WB') || text(row.pc_ip)),
      sensorCount: Number(row.sensor_qty) || 0,
      gateConfig: canonical(row.gate_config),
      isActive: isOn(row.is_active),
    }

    const existing = await prisma.controller.findFirst({
      where: {
        controllerIp,
        controllerPort,
        usage,
        wbSide,
      },
    })

    if (existing) {
      await prisma.controller.update({
        where: { id: existing.id },
        data: values,
      })
    } else {
      await prisma.controller.create({
        data: {
          controllerIp,
          controllerPort,
          usage,
          wbSide,
          ...values,
        },
      })
    }

    count++
  }

  return count
}

async function importCards(data: VcfData) {
  let count = 0

  for (const row of data.cards) {
    const cardNumber = text(row.card_no)

    if (!cardNumber) continue

    const values = {
      status: isOn(row.is_active) ? text(row.status) || 'available' : 'inactive',
      isBypassCard: isOn(row.is_bypass_card),
    }

    await prisma.rfidCard.upsert({
      where: { cardNumber },
      create: {
        cardNumber,
        ...values,
      },
      update: values,
    })

    count++
  }

  return count
}

async function importVcf(file: string) {
  const data = JSON.parse(await readFile(file, 'utf8')) as VcfData
  const roleIds = await importRoles(data)
  const users = await importUsers(data, roleIds)
  const flows = await importStageConfig(data)
  const tanks = await importTanks(data)
  const controllers = await importControllers(data)
  const cards = await importCards(data)

  console.log(`roles ${roleIds.size}; new users ${users.created}, role links ${users.roles}`)

  if (users.skipped.length)
    console.log(
      `accounts with a VCF username left as they are (check each; TECHNICAL.md, Operasional): ${users.skipped.join(', ')}`,
    )

  console.log(
    `stage config set on ${TRANSACTIONS.join('/')}; commodity flows: ${flows.join(', ') || '-'}`,
  )

  console.log(
    `tanks ${tanks.tanks}, holes ${tanks.holes}, controllers ${controllers}, rfid cards ${cards}`,
  )
}

async function main() {
  const exportFile = arg('export')
  const importFile = arg('import')

  if (exportFile) await exportVcf(exportFile)

  if (importFile) await importVcf(importFile)

  if (!exportFile && !importFile) {
    // Holds password hashes: kept out of the repository.
    const file = join(tmpdir(), 'vcf-backfill.json')

    await exportVcf(file)
    await importVcf(file)
  }
}

main()
  .catch((err: unknown) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
