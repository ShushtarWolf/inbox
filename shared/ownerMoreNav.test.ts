import { describe, expect, it } from 'vitest'
import { filterOwnerMoreTilePaths } from './ownerMoreNav.ts'

const flagsOn = {
  packagesEnabled: true,
  ownerStaffEnabled: true,
  competitionsVisible: true,
}

describe('filterOwnerMoreTilePaths', () => {
  it('shows CRM and other tiles for OWNER', () => {
    const paths = filterOwnerMoreTilePaths(
      { role: 'OWNER', permissionsJson: '["calendar","settings","crm"]', club: { slug: 'qa' } },
      flagsOn,
    )
    expect(paths).toContain('/owner/crm')
    expect(paths).toContain('/owner/bookings')
    expect(paths.length).toBeGreaterThan(3)
  })

  it('shows only calendar-gated tiles for COACH (not CRM/support)', () => {
    const paths = filterOwnerMoreTilePaths(
      { role: 'COACH', permissionsJson: '[]', club: { slug: 'qa' } },
      flagsOn,
    )
    expect(paths).not.toContain('/owner/crm')
    expect(paths).not.toContain('/owner/support')
    expect(paths).toContain('/owner/packages')
    expect(paths).toContain('/owner/bookings')
  })

  it('applies default permissions for MANAGER with empty JSON', () => {
    const paths = filterOwnerMoreTilePaths(
      { role: 'MANAGER', permissionsJson: null, club: { slug: 'qa' } },
      flagsOn,
    )
    expect(paths).toContain('/owner/crm')
    expect(paths).toContain('/owner/packages')
  })

  it('returns nothing when membership is missing', () => {
    expect(filterOwnerMoreTilePaths(undefined, flagsOn)).toEqual([])
  })
})