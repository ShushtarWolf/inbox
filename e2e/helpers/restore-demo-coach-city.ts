import { execSync } from 'node:child_process'
import path from 'node:path'

/** Reset seeded demo coach (coach@inbox.local) city without login churn. */
export function restoreDemoCoachCityInDb(city = 'تهران') {
  const repoRoot = path.resolve(import.meta.dirname, '../..')
  const sql = `UPDATE "Coach" c SET city = '${city.replace(/'/g, "''")}' FROM "User" u WHERE c."userId" = u.id AND u.email = 'coach@inbox.local';`
  execSync(
    `npx prisma db execute --schema prisma/schema.prisma --stdin`,
    {
      cwd: repoRoot,
      env: { ...process.env },
      input: sql,
      stdio: ['pipe', 'ignore', 'ignore'],
    },
  )
}