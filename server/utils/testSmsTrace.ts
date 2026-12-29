import { AsyncLocalStorage } from 'node:async_hooks'
import { getRequestHeader, type H3Event } from 'h3'

export type TestSmsTraceEntry = {
  channel: 'guest' | 'owner' | 'admin'
  action: 'send' | 'skip'
  template?: string
  reason?: string
}

const captureAls = new AsyncLocalStorage<TestSmsTraceEntry[]>()

function channelForTemplate(template?: string, purpose?: string): TestSmsTraceEntry['channel'] {
  const t = (template || '').toUpperCase()
  if (t.startsWith('ADMIN_')) return 'admin'
  if (t.startsWith('OWNER_') || t.includes('OWNER_BOOKING')) return 'owner'
  if (purpose === 'otp') return 'guest'
  return 'guest'
}

export function testSmsTraceEnabled(event: H3Event | undefined): boolean {
  if (process.env.ALLOW_DEMO_AUTH !== 'true') return false
  if (!event) return false
  try {
    return getRequestHeader(event, 'x-inbox-test-sms-trace') === '1'
  } catch {
    return false
  }
}

export async function runWithTestSmsCapture<T>(enabled: boolean, fn: () => Promise<T>): Promise<T> {
  if (!enabled) return fn()
  return captureAls.run([], fn)
}

export function currentTestSmsCapture(): TestSmsTraceEntry[] | undefined {
  return captureAls.getStore()
}

export function recordTestSmsSkip(entry: Omit<TestSmsTraceEntry, 'action'>) {
  captureAls.getStore()?.push({ ...entry, action: 'skip' })
}

export function recordTestSmsProviderSend(opts: { template?: string; purpose?: string }) {
  const buf = captureAls.getStore()
  if (!buf) return
  const template = opts.template?.trim()
    || (opts.purpose === 'notify' ? 'SMS_NOTIFY' : opts.purpose || 'SMS')
  buf.push({
    channel: channelForTemplate(template, opts.purpose),
    action: 'send',
    template,
  })
}