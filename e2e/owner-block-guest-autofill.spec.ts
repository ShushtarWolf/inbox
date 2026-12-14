import { test } from '@playwright/test'
import { loginOwnerPassword } from './helpers/owner-panel.ts'

/**
 * IB-88 — block/reserve guest autofill from CRM must work on phone and desktop.
 * Unskip when the feature branch merges.
 */
test.describe('owner block guest autofill (IB-88)', () => {
  test.fixme('guest autofill from club directory does not leave stale overlay or block submit', async ({ page }) => {
    await loginOwnerPassword(page)
    await page.goto('/owner/calendar')
    // TODO(IB-88): select blocked slot flow, pick saved guest, assert fields + reserve API once on each viewport.
  })
})