import { getRequestHeader, type H3Event } from 'h3'

export type TestSmsTraceEntry = {
  channel: 'guest' | 'owner' | 'admin'
  action: 'send' | 'skip'
  template?: string
  reason?: string
}

let activeCapture: TestSmsTraceEntry[] | null = null

export function testSmsTraceEnabled(event: H3Event | undefined): boolean {
  if (process.env.ALLOW_DEMO_AUTH !== 'true') return false
  if (!event) return false
  try {
    return getRequestHeader(event, 'x-inbox-test-sms-trace') === '1'
  } catch {
    return false
  }
}

/** Start per-request SMS capture (E2E only). Never enabled in production without ALLOW_DEMO_AUTH. */
export function beginTestSmsCapture(): TestSmsTraceEntry[] {
  const buf: TestSmsTraceEntry[] = []
  activeCapture = buf
  return buf
}

export function endTestSmsCapture() {
  activeCapture = null
}

export function recordTestSmsSkip(entry: Omit<TestSmsTraceEntry, 'action'>) {
  if (activeCapture) activeCapture.push({ ...entry, action: 'skip' })
}

/** Called from sendSms when a provider is invoked (log/Kavenegar). */
export function recordTestSmsProviderSend(opts: {
  template?: string
  purpose?: string
}) {
  if (!activeCapture) return
  const template = opts.template?.trim()
    || (opts.purpose === 'notify' ? 'SMS_NOTIFY' : opts.purpose || 'SMS')
  activeCapture.push({ channel: 'guest', action: 'send', template })
}