import { applyGiftVoucherToSubtotal, normalizeGiftVoucherCode } from '#shared/giftVoucher.ts'
import { assertGiftVoucherUsable, findGiftVoucherByInput } from '../../utils/giftVouchers'
import { enforceRateLimit } from '../../utils/rateLimit'

export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, 'gift-vouchers:validate')
  await requireUser(event)
  const body = await readBody<{
    code?: string
    subtotal?: number
    courtSubtotal?: number
    nonCourtSubtotal?: number
  }>(event)

  const code = normalizeGiftVoucherCode(body?.code)
  if (!code) {
    throw createError({ statusCode: 400, statusMessage: 'GIFT_VOUCHER_REQUIRED' })
  }

  const nonCourtSubtotal = Math.max(0, Math.round(Number(body?.nonCourtSubtotal) || 0))
  const courtSubtotal = body?.courtSubtotal != null
    ? Math.max(0, Math.round(Number(body.courtSubtotal) || 0))
    : Math.max(0, Math.round(Number(body?.subtotal) || 0))
  const subtotal = courtSubtotal + nonCourtSubtotal

  const row = await findGiftVoucherByInput(code)
  if (!row) {
    throw createError({ statusCode: 400, statusMessage: 'GIFT_VOUCHER_INVALID' })
  }
  assertGiftVoucherUsable(row)
  const applied = applyGiftVoucherToSubtotal(subtotal, row.amountToman)

  return {
    kind: 'gift' as const,
    code: row.code,
    amountToman: row.amountToman,
    campaignNameFa: row.campaign.nameFa,
    courtSubtotal,
    nonCourtSubtotal,
    subtotal: applied.subtotalBeforeGift,
    giftAmount: applied.giftAmount,
    total: applied.total,
  }
})