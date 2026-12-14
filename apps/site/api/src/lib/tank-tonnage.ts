import { safeJsonParse } from './mobile-response'
import { decimalToNumber, parseStageConfig } from './flow-helpers'
import type {
  TankLabQualityGroup,
  TankTonnageRegistrationInput,
  TankTonnageRow,
} from '../types/tcs'

function resolveNetWeightKg(wt: TankTonnageRegistrationInput['weighing']): number | null {
  if (!wt) {
    return null
  }

  const net = decimalToNumber(wt.netKg)

  if (net !== null && net > 0) {
    return net
  }

  const first = decimalToNumber(wt.firstWeightKg)
  const second = decimalToNumber(wt.secondWeightKg)

  if (first !== null && first > 0 && second !== null && second > 0) {
    const diff = Math.abs(first - second)

    return diff > 0 ? diff : null
  }

  return null
}

function normalizeTankName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toUpperCase()
}

export function computeTankTonnageRows(
  registrations: TankTonnageRegistrationInput[],
  tankNoById: Map<string, string>,
): TankTonnageRow[] {
  if (registrations.length === 0) {
    return []
  }

  const byTank = new Map<
    string,
    {
      tank: string
      unloading_trucks: number
      unloading_kg: number
      loading_trucks: number
      loading_kg: number
      total_kg: number
      trucks_without_weight: number
      labAccumulator: Map<
        string,
        Map<string, { name: string; label: string; sum: number; count: number }>
      >
    }
  >()

  for (const reg of registrations) {
    const mhSubs = reg.submissions
      .filter(
        (sub) =>
          sub.status === 'approved' &&
          (sub.stage.stageCode === 'loading' || sub.stage.stageCode === 'unloading'),
      )
      .sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime())

    let latestTankName: string | null = null
    let latestDirection: 'loading' | 'unloading' | null = null
    let latestCycle = 1

    for (const sub of mhSubs) {
      const data = safeJsonParse<Record<string, unknown>>(sub.submittedData, {})
      const rawTankId = data.tank_id ? String(data.tank_id).trim() : ''

      const rawTankNo =
        (rawTankId && tankNoById.get(rawTankId)) ||
        (data.tank_no ? String(data.tank_no) : '') ||
        (data.tank ? String(data.tank) : '')

      if (rawTankNo.trim().length > 0) {
        latestTankName = normalizeTankName(rawTankNo)
        latestDirection = sub.stage.stageCode === 'loading' ? 'loading' : 'unloading'
        latestCycle = sub.cycleCount
      }
    }

    if (!latestTankName || !latestDirection) {
      continue
    }

    let bucket = byTank.get(latestTankName)

    if (!bucket) {
      bucket = {
        tank: latestTankName,
        unloading_trucks: 0,
        unloading_kg: 0,
        loading_trucks: 0,
        loading_kg: 0,
        total_kg: 0,
        trucks_without_weight: 0,
        labAccumulator: new Map(),
      }

      byTank.set(latestTankName, bucket)
    }

    if (latestDirection === 'loading') {
      bucket.loading_trucks++
    } else {
      bucket.unloading_trucks++
    }

    const netKg = resolveNetWeightKg(reg.weighing)

    if (netKg === null) {
      bucket.trucks_without_weight++
    } else if (latestDirection === 'loading') {
      bucket.loading_kg += netKg
      bucket.total_kg += netKg
    } else {
      bucket.unloading_kg += netKg
      bucket.total_kg += netKg
    }

    if (latestDirection === 'unloading') {
      const latestLab = reg.submissions
        .filter(
          (sub) =>
            sub.stage.stageCode === 'lab' &&
            sub.status === 'approved' &&
            sub.cycleCount === latestCycle,
        )
        .sort((a, b) => b.submittedAt.getTime() - a.submittedAt.getTime())[0]

      if (latestLab) {
        const labData = safeJsonParse<Record<string, unknown>>(latestLab.submittedData, {})
        const labConfig = parseStageConfig(latestLab.stage.config)
        const configuredFields = labConfig.fields ?? []

        const commodityCode = (reg.dos[0]?.commodityCode ?? '').toUpperCase() || 'UNKNOWN'
        let commodityMap = bucket.labAccumulator.get(commodityCode)

        if (!commodityMap) {
          commodityMap = new Map()
          bucket.labAccumulator.set(commodityCode, commodityMap)
        }

        for (const field of configuredFields) {
          if (field.name === 'remarks' || field.name === 'spec_status') {
            continue
          }

          const rawVal = labData[field.name]

          if (rawVal === null || rawVal === undefined || rawVal === '') {
            continue
          }

          const numVal = Number(rawVal)

          if (!Number.isFinite(numVal)) {
            continue
          }

          const existingMetric = commodityMap.get(field.name) ?? {
            name: field.name,
            label: field.label ?? field.name,
            sum: 0,
            count: 0,
          }

          existingMetric.sum += numVal
          existingMetric.count += 1
          commodityMap.set(field.name, existingMetric)
        }
      }
    }
  }

  const rows: TankTonnageRow[] = [...byTank.values()].map((entry) => {
    const quality: TankLabQualityGroup[] = [...entry.labAccumulator.entries()].map(
      ([commodity, metricsMap]) => ({
        commodity,
        metrics: [...metricsMap.values()].map((metric) => ({
          name: metric.name,
          label: metric.label,
          average: metric.count > 0 ? Math.round((metric.sum / metric.count) * 1000) / 1000 : null,
          samples: metric.count,
        })),
      }),
    )

    return {
      tank: entry.tank,
      unloading_trucks: entry.unloading_trucks,
      unloading_kg: Math.round(entry.unloading_kg * 100) / 100,
      loading_trucks: entry.loading_trucks,
      loading_kg: Math.round(entry.loading_kg * 100) / 100,
      total_kg: Math.round(entry.total_kg * 100) / 100,
      trucks_without_weight: entry.trucks_without_weight,
      quality,
    }
  })

  rows.sort((a, b) => b.total_kg - a.total_kg || a.tank.localeCompare(b.tank))

  return rows
}
