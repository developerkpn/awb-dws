import { prisma } from '../../config/prisma'

export default {
  findInfractions(filters: { status?: string; search?: string }) {
    return prisma.driverInfraction.findMany({
      where: {
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.search
          ? {
              OR: [
                {
                  driverName: { contains: filters.search },
                },
                {
                  licenseNumber: { contains: filters.search },
                },
                {
                  plateNumber: { contains: filters.search },
                },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
    })
  },

  findById(id: number) {
    return prisma.driverInfraction.findUnique({
      where: { id },
    })
  },

  findAllBlacklisted() {
    return prisma.driverInfraction.findMany({
      where: { status: 'blacklisted' },
      orderBy: { blacklistedAt: 'desc' },
    })
  },

  findBlacklistedMasterDrivers() {
    return prisma.driver.findMany({
      where: { isBlacklisted: true },
      select: {
        id: true,
        licenseNumber: true,
        name: true,
        truckNumber: true,
        source: true,
      },
    })
  },

  updateMasterDriversBlacklistByIds(ids: string[], isBlacklisted: boolean) {
    if (ids.length === 0) {
      return Promise.resolve({ count: 0 })
    }

    return prisma.driver.updateMany({
      where: {
        id: { in: ids },
      },
      data: { isBlacklisted },
    })
  },

  /** Updates every infraction whose SIM matches once spaces, NBSP and dashes are removed. */
  updateByNormalizedLicense(
    normalized: string,
    data: {
      status: string
      blacklistedAt: Date | null
      blacklistedBy: string | null
      remarks: string | null
    },
  ) {
    return prisma.$executeRaw`
      UPDATE awb_driver_infraction
      SET status = ${data.status}, blacklisted_at = ${data.blacklistedAt},
        blacklisted_by = ${data.blacklistedBy}, remarks = ${data.remarks},
        updated_at = SYSUTCDATETIME()
      WHERE UPPER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(license_number,
        ' ', ''), '-', ''), CHAR(9), ''), CHAR(10), ''), CHAR(13), ''), NCHAR(160), '')) = ${normalized}`
  },
}
