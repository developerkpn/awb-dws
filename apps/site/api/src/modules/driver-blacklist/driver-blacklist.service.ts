import { assertManagerUser } from '../../lib/manager-scope'
import { MobileApiError } from '../../lib/mobile-response'
import driverBlacklistRepository from './driver-blacklist.repository'
import type { ActiveBlacklistMatch, MobileAuthUser } from '../../types/tcs'

/** SIM key for comparison: the same characters are stripped in SQL (`driver-blacklist.repository`). */
export function normalizeLicenseNumber(raw: string): string {
  return raw.replace(/[ \t\r\n\u00A0-]+/g, '').toUpperCase()
}

function presentInfraction(
  row: Awaited<ReturnType<typeof driverBlacklistRepository.findInfractions>>[number],
) {
  return {
    id: row.id,
    registration_id: row.registrationId,
    sim_number: row.licenseNumber,
    license_number: row.licenseNumber,
    driver_name: row.driverName,
    plate_number: row.plateNumber,
    gate_type: row.gateType,
    status: row.status,
    flagged_at: row.flaggedAt.toISOString(),
    blacklisted_at: row.blacklistedAt ? row.blacklistedAt.toISOString() : null,
    blacklisted_by: row.blacklistedBy,
    remarks: row.remarks,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  }
}

export default {
  async listInfractions(user: MobileAuthUser, filters: { status?: string; search?: string }) {
    assertManagerUser(user)
    const rows = await driverBlacklistRepository.findInfractions(filters)

    return rows.map(presentInfraction)
  },

  async blacklistDriver(user: MobileAuthUser, id: number, remarks?: string | null) {
    assertManagerUser(user)
    const infraction = await driverBlacklistRepository.findById(id)

    if (!infraction) {
      throw new MobileApiError('Driver infraction not found.', 404)
    }

    if (infraction.status === 'blacklisted') {
      throw new MobileApiError('Supir ini sudah di-blacklist sebelumnya.', 422)
    }

    const now = new Date()
    const actor = user.name || user.username || 'Operator'

    await driverBlacklistRepository.updateByNormalizedLicense(
      normalizeLicenseNumber(infraction.licenseNumber),
      {
        status: 'blacklisted',
        blacklistedAt: now,
        blacklistedBy: actor,
        remarks: remarks?.trim() || null,
      },
    )

    const updated = await driverBlacklistRepository.findById(id)

    return {
      message: 'Supir beserta seluruh riwayat pelanggarannya berhasil di-blacklist.',
      data: updated ? presentInfraction(updated) : null,
    }
  },

  async unblacklistDriver(user: MobileAuthUser, id: number) {
    assertManagerUser(user)
    const infraction = await driverBlacklistRepository.findById(id)

    if (!infraction) {
      throw new MobileApiError('Driver infraction not found.', 404)
    }

    if (infraction.status !== 'blacklisted') {
      throw new MobileApiError('Supir ini belum di-blacklist.', 422)
    }

    await driverBlacklistRepository.updateByNormalizedLicense(
      normalizeLicenseNumber(infraction.licenseNumber),
      {
        status: 'flagged',
        blacklistedAt: null,
        blacklistedBy: null,
        remarks: null,
      },
    )

    const target = normalizeLicenseNumber(infraction.licenseNumber)

    if (target) {
      const masterBlacklisted = await driverBlacklistRepository.findBlacklistedMasterDrivers()

      const matchingIds = masterBlacklisted
        .filter((d) => normalizeLicenseNumber(d.licenseNumber) === target)
        .map((d) => d.id)

      await driverBlacklistRepository.updateMasterDriversBlacklistByIds(matchingIds, false)
    }

    const updated = await driverBlacklistRepository.findById(id)

    return {
      message: 'Blacklist supir berhasil dicabut dari seluruh riwayat pelanggarannya.',
      data: updated ? presentInfraction(updated) : null,
    }
  },

  /** Registration's blacklist check: normalized SIM only (never the name), infractions and mst_driver. */
  async findActiveBlacklistByLicense(licenseNumber: string): Promise<ActiveBlacklistMatch | null> {
    const target = normalizeLicenseNumber(licenseNumber)

    if (!target) {
      return null
    }

    const [blacklistedRows, masterBlacklisted] = await Promise.all([
      driverBlacklistRepository.findAllBlacklisted(),
      driverBlacklistRepository.findBlacklistedMasterDrivers(),
    ])

    const infractionMatch = blacklistedRows.find(
      (row) => normalizeLicenseNumber(row.licenseNumber) === target,
    )

    if (infractionMatch) {
      return {
        source: 'infraction',
        infractionId: infractionMatch.id,
        licenseNumber: infractionMatch.licenseNumber,
        driverName: infractionMatch.driverName,
        plateNumber: infractionMatch.plateNumber,
        gateType: infractionMatch.gateType,
        remarks: infractionMatch.remarks,
        blacklistedAt: infractionMatch.blacklistedAt,
        blacklistedBy: infractionMatch.blacklistedBy,
      }
    }

    const masterMatch = masterBlacklisted.find(
      (driver) => normalizeLicenseNumber(driver.licenseNumber) === target,
    )

    if (masterMatch) {
      return {
        source: 'master',
        infractionId: null,
        licenseNumber: masterMatch.licenseNumber,
        driverName: masterMatch.name,
        plateNumber: masterMatch.truckNumber ?? '',
        gateType: masterMatch.source,
        remarks: 'Supir berstatus blacklist di data master WB.NET.',
        blacklistedAt: null,
        blacklistedBy: masterMatch.source,
      }
    }

    return null
  },
}
