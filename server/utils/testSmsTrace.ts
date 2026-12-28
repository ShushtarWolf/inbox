import { getRequestHeader, type H3Event } from 'h3'

export type TestSmsTraceEntry = {
  channel: 'guest' | 'owner'
  action: 'send' | 'skip'
  template?: string
  reason?: string
}

export function testSmsTraceEnabled(event: H3Event | undefined): boolean {
  if (process.env.ALLOW_DEMO_AUTH !== 'true') return false
  if (!event) return false
  try {
    return getRequestHeader(event, 'x-inbox-test-sms-trace') === '1'
  } catch {
    // Vitest stubs pass `{ body }` without an h3 node; tracing is E2E-only.
    return false
  }
}

export function traceSms(
  trace: TestSmsTraceEntry[] | null,
  entry: TestSmsTraceEntry,
) {
  if (trace) trace.push(entry)
}