#!/usr/bin/env node
/** CI e2e — start built server, run Playwright, shut down. */
import { spawn, spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const port = new URL(base).port || '3000'

async function waitForHealth(timeoutMs = 120_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) return
    } catch {
      // server still booting
    }
    await delay(2000)
  }
  throw new Error(`Server did not become healthy at ${base}/api/health within ${timeoutMs}ms`)
}

function productionE2eServerEnv() {
  const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
  const session = process.env.NUXT_SESSION_PASSWORD || ''
  const needsSession = !session || session.includes('change-me')
  return {
    // Match .github/workflows/ci.yml defaults for local `npm run test:e2e:ci`.
    CI: process.env.CI ?? 'true',
    ADMIN_PROVISION_SECRET:
      process.env.ADMIN_PROVISION_SECRET ?? 'ci-admin-provision-secret-for-smoke-tests',
    ALLOW_DEMO_AUTH: process.env.ALLOW_DEMO_AUTH ?? 'true',
    // Owner dual-viewport suite logs in dozens of times per worker; 100 was tight on long runs.
    RATE_LIMIT_MAX: process.env.RATE_LIMIT_MAX ?? '200',
    OTP_PHONE_SEND_MAX: process.env.OTP_PHONE_SEND_MAX ?? '100',
    OTP_PHONE_VERIFY_MAX: process.env.OTP_PHONE_VERIFY_MAX ?? '100',
    OTP_RESEND_COOLDOWN_MS: process.env.OTP_RESEND_COOLDOWN_MS ?? '0',
    RECURRING_RESERVE_ENABLED: process.env.RECURRING_RESERVE_ENABLED ?? 'true',
    NUXT_PUBLIC_RECURRING_RESERVE_ENABLED: process.env.NUXT_PUBLIC_RECURRING_RESERVE_ENABLED ?? 'true',
    // CI job sets PAYMENTS_MODE=pay_at_club for unit tests; Playwright server needs test|live for athlete court e2e.
    PAYMENTS_MODE: 'test',
    NUXT_PUBLIC_PAYMENTS_MODE: 'test',
    // Coach IB-90 UI e2e: coach routes must not redirect to /clubs when product is on.
    PILOT_NO_COACH: process.env.PILOT_NO_COACH ?? 'false',
    NUXT_PUBLIC_PILOT_NO_COACH: process.env.NUXT_PUBLIC_PILOT_NO_COACH ?? 'false',
    // Owner package desk e2e needs the class-package flag the CI build already uses.
    PACKAGES_ENABLED: process.env.PACKAGES_ENABLED ?? 'true',
    NUXT_PUBLIC_PACKAGES_ENABLED: process.env.NUXT_PUBLIC_PACKAGES_ENABLED ?? 'true',
    // WebKit drops Secure session cookies on http://127.0.0.1 (owner-panel-phone + ios-safari-taps).
    NUXT_SESSION_COOKIE_SECURE: process.env.NUXT_SESSION_COOKIE_SECURE ?? 'false',
    COMPETITIONS_ENABLED: process.env.COMPETITIONS_ENABLED ?? 'true',
    NUXT_PUBLIC_COMPETITIONS_ENABLED: process.env.NUXT_PUBLIC_COMPETITIONS_ENABLED ?? 'true',
    SMS_PROVIDER: process.env.SMS_PROVIDER ?? 'log',
    KAVENEGAR_TEMPLATE_PAY_LINK: process.env.KAVENEGAR_TEMPLATE_PAY_LINK ?? 'payments',
    NUXT_PUBLIC_ENAMAD_ID: process.env.NUXT_PUBLIC_ENAMAD_ID ?? 'ci-enamad-id',
    NUXT_PUBLIC_ENAMAD_CODE: process.env.NUXT_PUBLIC_ENAMAD_CODE ?? 'ci-enamad-code',
    ENAMAD_LOGO_UPSTREAM: process.env.ENAMAD_LOGO_UPSTREAM ?? `${base}/icons/icon-192.png`,
    ...(needsSession
      ? { NUXT_SESSION_PASSWORD: 'ci-test-session-password-at-least-32-characters-long' }
      : {}),
  }
}

function startServer() {
  const child = spawn('node', ['.output/server/index.mjs'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ...productionE2eServerEnv(),
      PORT: port,
      HOST: '127.0.0.1',
      NITRO_HOST: '127.0.0.1',
      NITRO_PORT: port,
    },
  })
  child.stdout.on('data', (chunk) => process.stdout.write(`[server] ${chunk}`))
  child.stderr.on('data', (chunk) => process.stderr.write(`[server] ${chunk}`))
  return child
}

async function main() {
  // Avoid stale listeners from a previous local run on the same port.
  spawnSync('fuser', ['-k', `${port}/tcp`], { stdio: 'ignore' })
  await delay(500)
  const server = startServer()
  let exitCode = 0

  const shutdown = () => {
    if (!server.killed) server.kill('SIGTERM')
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)

  try {
    await waitForHealth()
    console.log('[ci-e2e] server healthy')
    const result = spawnSync('npx', ['playwright', 'test'], {
      stdio: 'inherit',
      env: { ...process.env, CI: 'true', BASE_URL: base },
    })
    if (result.status !== 0) throw new Error(`playwright failed with exit ${result.status}`)
    console.log('[ci-e2e] all checks passed')
  } catch (error) {
    exitCode = 1
    console.error('[ci-e2e] failed:', error)
  } finally {
    shutdown()
    await delay(1000)
    if (!server.killed) server.kill('SIGKILL')
  }

  process.exit(exitCode)
}

main()
