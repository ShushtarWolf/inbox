import { describe, expect, it } from 'vitest'
import { hasOwnerPermission, parsePermissions } from './ownerPermissions.ts'
import {
  ownerHasActiveClub,
  pickDefaultOwnerClubId,
  pickOwnerMembership,
  pickOwnerMembershipForDeskUi,
} from './ownerClubSelection.ts'

const memberships = [
  { isPrimary: true, club: { id: 'c-pending', status: 'PENDING' } },
  { isPrimary: false, club: { id: 'c-active', status: 'ACTIVE' } },
]

const dualRoleSameClub = [
  {
    role: 'COACH',
    permissionsJson: '[]',
    isPrimary: false,
    clubId: 'c1',
    club: { id: 'c1', status: 'ACTIVE' as const },
  },
  {
    role: 'OWNER',
    permissionsJson: '["calendar","settings","crm"]',
    isPrimary: true,
    clubId: 'c1',
    club: { id: 'c1', status: 'ACTIVE' as const },
  },
]

describe('ownerClubSelection', () => {
  it('defaults to ACTIVE club when cookie unset', () => {
    expect(pickDefaultOwnerClubId(memberships, null)).toBe('c-active')
    expect(pickOwnerMembership(memberships, null).club.id).toBe('c-active')
  })

  it('respects valid cookie for pending club', () => {
    expect(pickDefaultOwnerClubId(memberships, 'c-pending')).toBe('c-pending')
    expect(pickOwnerMembership(memberships, 'c-pending').club.id).toBe('c-pending')
  })

  it('detects any active club', () => {
    expect(ownerHasActiveClub(memberships)).toBe(true)
    expect(ownerHasActiveClub([memberships[0]!])).toBe(false)
  })

  it('pickOwnerMembership keeps first row for selected club (requireOwnerClub parity)', () => {
    const picked = pickOwnerMembership(dualRoleSameClub, 'c1')
    expect(picked.role).toBe('COACH')
    const permissions = parsePermissions(picked.permissionsJson)
    expect(picked.role !== 'OWNER' && !hasOwnerPermission(permissions, 'crm')).toBe(true)
  })

  it('pickOwnerMembershipForDeskUi prefers OWNER for same club (client More nav)', () => {
    expect(pickOwnerMembershipForDeskUi(dualRoleSameClub, 'c1').role).toBe('OWNER')
    expect(pickOwnerMembershipForDeskUi(dualRoleSameClub, null).role).toBe('OWNER')
  })

  it('pickOwnerMembership ignores stale selected id (hidden club) and picks listed ACTIVE club', () => {
    const listedOnly = [
      { isPrimary: false, club: { id: 'club-73e479', status: 'ACTIVE' as const } },
    ]
    expect(pickOwnerMembership(listedOnly, 'iust-tennis-hidden-id').club.id).toBe('club-73e479')
  })

  it('skips malformed membership rows without nested club (login hydration race)', () => {
    const rows = [
      { role: 'OWNER', isPrimary: true } as { isPrimary: boolean; club: { id: string; status: 'ACTIVE' } },
      { isPrimary: false, club: { id: 'club-73e479', status: 'ACTIVE' as const } },
    ]
    expect(pickDefaultOwnerClubId(rows, 'stale-hidden')).toBe('club-73e479')
    expect(pickOwnerMembershipForDeskUi(rows, 'stale-hidden').club.id).toBe('club-73e479')
  })
})