import { getRequestHeader, type H3Event } from 'h3'

export type TestSmsTraceEntry = {
  channel: 'guest' | 'owner'
  action: 'send' | 'skip'
  template?: string
  reason?: string
}

export function testSmsTraceEnabled(event: H3Event): boolean {
  if (process.env.ALLOW_DEMO_AUTH !== 'true') return false
  return getRequestHeader(event, 'x-inbox-test-sms-trace') === '1'
}

export function traceSms(
  trace: TestSmsTraceEntry[] | null,
  entry: TestSmsTraceEntry,
) {
  if (trace) trace.push(entry)
}