import { describe, expect, it } from 'vitest'
import { openMatchJoinIdempotencyKey } from '#shared/openMatch.ts'

/**
 * Mirrors checkout.openMatchParticipantId metadata rules from checkout.post.ts:
 * purpose stays open_match; wallet modes map like court booking.
 */
function buildOpenMatchCheckoutMeta(opts: {
  openMatchId: string
  openMatchParticipantId: string
  useWallet: boolean | 'full' | 'partial' | false
  amount: number
}) {
  const useWalletMode = opts.useWallet === true || opts.useWallet === 'full'
    ? 'full'
    : opts.useWallet === 'partial'
      ? 'partial'
      : 'ipg'
  return {
    purpose: 'open_match' as const,
    openMatchId: opts.openMatchId,
    openMatchParticipantId: opts.openMatchParticipantId,
    useWalletMode,
    amount: opts.amount,
    idempotencyKey: openMatchJoinIdempotencyKey(
      opts.openMatchId,
      'user',
      opts.openMatchParticipantId,
      'attempt1',
    ),
  }
}

describe('open-match checkout rails', () => {
  it('keeps purpose=open_match for IPG / full wallet / partial', () => {
    for (const useWallet of [false, true, 'full', 'partial'] as const) {
      const meta = buildOpenMatchCheckoutMeta({
        openMatchId: 'om-1',
        openMatchParticipantId: 'part-1',
        useWallet,
        amount: 150_000,
      })
      expect(meta.purpose).toBe('open_match')
      expect(meta.openMatchParticipantId).toBe('part-1')
    }
  })

  it('maps wallet modes distinctly', () => {
    expect(buildOpenMatchCheckoutMeta({
      openMatchId: 'om', openMatchParticipantId: 'p', useWallet: false, amount: 1,
    }).useWalletMode).toBe('ipg')
    expect(buildOpenMatchCheckoutMeta({
      openMatchId: 'om', openMatchParticipantId: 'p', useWallet: true, amount: 1,
    }).useWalletMode).toBe('full')
    expect(buildOpenMatchCheckoutMeta({
      openMatchId: 'om', openMatchParticipantId: 'p', useWallet: 'partial', amount: 1,
    }).useWalletMode).toBe('partial')
  })

  it('uses a unique attempt key for rejoin after abandon', () => {
    const first = openMatchJoinIdempotencyKey('om', 'u', 'part', 'leave1')
    const second = openMatchJoinIdempotencyKey('om', 'u', 'part', 'rejoin2')
    expect(first).not.toBe(second)
  })
})
