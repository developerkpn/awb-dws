import { assertManagerUser } from '../../lib/manager-scope'
import { MobileApiError } from '../../lib/mobile-response'
import driverBlacklistRepository from './driver-blacklist.repository'
import type { ActiveBlacklistMatch, MobileAuthUser } from '../../types/tcs'

/** Normalizes driver license (SIM) values for comparison without altering displayed format. */
export function normalizeLicenseNumber(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase()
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

    await driverBlacklistRepository.updateByLicenseNumber(infraction.licenseNumber, {
      status: 'blacklisted',
      blacklistedAt: now,
      blacklistedBy: actor,
      remarks: remarks?.trim() || null,
    })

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

    await driverBlacklistRepository.updateByLicenseNumber(infraction.licenseNumber, {
      status: 'flagged',
      blacklistedAt: null,
      blacklistedBy: null,
      remarks: null,
    })

    const updated = await driverBlacklistRepository.findById(id)

    return {
      message: 'Blacklist supir berhasil dicabut dari seluruh riwayat pelanggarannya.',
      data: updated ? presentInfraction(updated) : null,
    }
  },

  /**
   * Reusable blacklist check invoked during registration.
   * Matches strictly by normalized SIM/license number (never by driver name).
   */
  async findActiveBlacklistByLicense(licenseNumber: string): Promise<ActiveBlacklistMatch | null> {
    const target = normalizeLicenseNumber(licenseNumber)

    if (!target) {
      return null
    }

    const blacklistedRows = await driverBlacklistRepository.findAllBlacklisted()

    const match = blacklistedRows.find(
      (row) => normalizeLicenseNumber(row.licenseNumber) === target,
    )

    if (!match) {
      return null
    }

    return {
      infractionId: match.id,
      licenseNumber: match.licenseNumber,
      driverName: match.driverName,
      plateNumber: match.plateNumber,
      gateType: match.gateType,
      remarks: match.remarks,
      blacklistedAt: match.blacklistedAt,
      blacklistedBy: match.blacklistedBy,
    }
  },
}
