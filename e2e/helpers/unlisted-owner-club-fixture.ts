import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PILOT_CLUB_SLUG } from '../../shared/pilotClub.ts'

const REPO_ROOT = new URL('../..', import.meta.url).pathname

function fixtureEnv() {
  const env = { ...process.env }
  if (!env.DATABASE_URL) {
    try {
      const dotenv = readFileSync(join(REPO_ROOT, '.env'), 'utf8')
      const match = dotenv.match(/^DATABASE_URL=(.+)$/m)
      if (match) env.DATABASE_URL = match[1]!.replace(/^["']|["']$/g, '')
    } catch {
      // ignore
    }
  }
  return env
}

/** Demo coach with multi-role columns — used for unlisted-only owner panel regression (IB-114). */
export const UNLISTED_ONLY_COACH_EMAIL = 'coach@inbox.local'

function withFixture(mode: 'apply' | 'restore' | 'apply-dual-owner' | 'restore-dual-owner') {
  const env = fixtureEnv()
  execSync(`npx tsx e2e/scripts/unlisted-owner-club-fixture.ts ${mode}`, {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    env,
  })
}

export function withUnlistedOnlyOwnerMembership<T>(run: () => T | Promise<T>): Promise<T> {
  withFixture('apply')
  return Promise.resolve(run()).finally(() => withFixture('restore'))
}

export const OWNER_DUAL_EMAIL = 'owner@inbox.local'

export function withListedAndHiddenOwnerMembership<T>(run: () => T | Promise<T>): Promise<T> {
  withFixture('apply-dual-owner')
  return Promise.resolve(run()).finally(() => withFixture('restore-dual-owner'))
}

export const HIDDEN_FIXTURE_SLUG = 'ib114-unlisted-e2e'
export { PILOT_CLUB_SLUG }