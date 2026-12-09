import { describe, expect, it } from 'vitest'
import { canAccessOwnerNav, parsePermissions } from './ownerPermissions.ts'

/** Mirrors OwnerMoreSheet.vue tile filter — OWNER must not lose every tile to a COACH row. */
function filterOwnerMoreTilePaths(opts: {
  role: string
  permissionsJson: string | null
  packagesEnabled: boolean
  ownerStaffEnabled: boolean
  competitionsVisible: boolean
}) {
  const permissions = parsePermissions(opts.permissionsJson)
  const isOwner = opts.role === 'OWNER'
  const items = [
    '/owner/crm',
    '/owner/packages',
    '/owner/reserve/package',
    '/owner/equipments',
    '/owner/discounts',
    '/owner/competitions',
    '/owner/support',
    '/owner/workers',
  ] as const

  return items.filter((path) => {
    if (path === '/owner/workers' && (!isOwner || !opts.ownerStaffEnabled)) return false
    if ((path === '/owner/packages' || path === '/owner/reserve/package') && !opts.packagesEnabled) return false
    if (path === '/owner/competitions' && !opts.competitionsVisible) return false
    if (path === '/owner/reserve/package' && !canAccessOwnerNav('/owner/packages', permissions, isOwner)) return false
    if (path === '/owner/reserve/package') return true
    return canAccessOwnerNav(path, permissions, isOwner)
  })
}

describe('owner more menu tiles', () => {
  it('shows CRM when staff row is OWNER (not empty like COACH with no perms)', () => {
    const paths = filterOwnerMoreTilePaths({
      role: 'OWNER',
      permissionsJson: '["calendar","crm","settings"]',
      packagesEnabled: true,
      ownerStaffEnabled: true,
      competitionsVisible: true,
    })
    expect(paths).toContain('/owner/crm')
    expect(paths.length).toBeGreaterThan(3)
  })

  it('is empty for COACH row with empty permissions (explains IB-86 wrong pick)', () => {
    const paths = filterOwnerMoreTilePaths({
      role: 'COACH',
      permissionsJson: '[]',
      packagesEnabled: true,
      ownerStaffEnabled: true,
      competitionsVisible: true,
    })
    expect(paths).toEqual([])
  })
})