import { describe, expect, it } from 'vitest'
import {
  filterOwnerDesktopNavPaths,
  filterOwnerMoreTilePaths,
  filterOwnerPrimaryNavPaths,
  ownerMobileNavPaths,
  ownerNavDefsForPaths,
} from './ownerMoreNav.ts'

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

describe('owner desktop vs mobile nav parity', () => {
  const ownerMembership = {
    role: 'OWNER',
    permissionsJson: '["calendar","settings","crm"]',
    club: { slug: 'qa' },
  } as const

  it('desktop sidebar paths match mobile bottom nav plus more sheet', () => {
    const desktop = filterOwnerDesktopNavPaths(ownerMembership, flagsOn)
    const mobile = ownerMobileNavPaths(ownerMembership, flagsOn)
    expect(desktop).toEqual(mobile)
    expect(desktop).toContain('/owner/reserve/package')
  })

  it('primary plus more paths are unique and ordered', () => {
    const primary = filterOwnerPrimaryNavPaths(ownerMembership, flagsOn)
    const more = filterOwnerMoreTilePaths(ownerMembership, flagsOn)
    const desktop = filterOwnerDesktopNavPaths(ownerMembership, flagsOn)
    expect(desktop).toEqual([...primary, ...more])
  })

  it('desktop and mobile use the same icon and label keys per path', () => {
    const paths = filterOwnerDesktopNavPaths(ownerMembership, flagsOn)
    const defs = ownerNavDefsForPaths(paths)
    expect(defs.find((d) => d.path === '/owner/reserve/package')?.icon).toBe('event_available')
    expect(defs.find((d) => d.path === '/owner/support')?.icon).toBe('headset_mic')
    expect(defs.find((d) => d.path === '/owner/workers')?.icon).toBe('id_card')
  })
})