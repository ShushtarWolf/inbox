import { beforeEach, describe, expect, it, vi } from 'vitest'
import { importClubListings } from './clubListingImport'

const findMany = vi.fn()
const create = vi.fn()

vi.stubGlobal('prisma', {
  club: { findMany, create },
})

describe('importClubListings', () => {
  beforeEach(() => {
    findMany.mockReset()
    create.mockReset()
  })

  it('dryRun skips creates but reports would-create rows', async () => {
    findMany.mockResolvedValue([])
    const result = await importClubListings(
      [{
        name: 'آکادمی تنیس خاوران تبریز',
        sport: 'تنیس',
        province: 'آذربایجان شرقی',
        city: 'تبریز',
        address: 'خیابان نمونه',
        source: 'وب‌تبریز',
      }],
      { dryRun: true },
    )
    expect(create).not.toHaveBeenCalled()
    expect(result.created).toHaveLength(1)
    expect(result.skipped).toHaveLength(0)
  })

  it('skips duplicate normalized name+city', async () => {
    findMany.mockResolvedValue([
      {
        nameFa: 'مجموعه تختی',
        city: 'سمنان',
        credentialsJson: null,
      },
    ])
    const result = await importClubListings(
      [{
        name: 'مجموعه  تختی',
        sport: 'تنیس',
        province: 'سمنان',
        city: 'سمنان',
        address: 'آدرس',
        source: 'research',
      }],
      { dryRun: true },
    )
    expect(result.skipped).toEqual([{ name: 'مجموعه تختی', reason: 'duplicate' }])
    expect(result.created).toHaveLength(0)
  })
})