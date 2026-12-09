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

  updateByLicenseNumber(
    licenseNumber: string,
    data: {
      status: string
      blacklistedAt: Date | null
      blacklistedBy: string | null
      remarks: string | null
    },
  ) {
    return prisma.driverInfraction.updateMany({
      where: { licenseNumber },
      data,
    })
  },
}
