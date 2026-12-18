import { prisma } from '../../src/config/prisma'
import { permissionCatalogue } from '../../src/modules/role-permission/permissions'

export async function seedPermissions(rolesByCode: Map<string, string>) {
  console.log('🔐 Seeding permissions...')

  const permissionsData = permissionCatalogue.map(([code, name, module]) => ({
    code,
    name,
    module,
  }))

  const permissionsByCode = new Map<string, string>()

  for (const p of permissionsData) {
    const perm = await prisma.permission.upsert({
      where: { code: p.code },
      update: {
        name: p.name,
        module: p.module,
      },
      create: {
        code: p.code,
        name: p.name,
        module: p.module,
      },
    })

    permissionsByCode.set(p.code, perm.id)
  }

  // Assign all permissions to ADMIN
  const adminRoleId = rolesByCode.get('ADMIN')!

  for (const permId of permissionsByCode.values()) {
    await prisma.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: adminRoleId,
          permissionId: permId,
        },
      },
      update: {},
      create: {
        roleId: adminRoleId,
        permissionId: permId,
      },
    })
  }

  console.log('✅ Permissions and role mappings seeded.')

  // Partners register trucks; Logistics reviews them and Commercial only looks.
  const partner = [
    'documents:create',
    'documents:read',
    'prereg:create',
    'prereg:read',
    'prereg:update',
  ]

  const granted: Record<string, string[]> = {
    LOGISTIC: [
      'documents:create',
      'documents:read',
      'prereg:approve',
      'prereg:delete',
      'prereg:read',
      'prereg:update',
    ],
    COMMERCIAL: ['documents:read', 'prereg:read'],
    CUSTOMER: partner,
    VENDOR: partner,
  }

  for (const [code, permissions] of Object.entries(granted)) {
    const roleId = rolesByCode.get(code)!
    const permissionIds = permissions.map((permission) => permissionsByCode.get(permission)!)

    await prisma.rolePermission.deleteMany({
      where: {
        roleId,
        permissionId: { notIn: permissionIds },
      },
    })

    await prisma.rolePermission.createMany({
      data: permissionIds.map((permissionId) => ({
        roleId,
        permissionId,
      })),
      skipDuplicates: true,
    })
  }
}
