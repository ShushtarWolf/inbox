import { verifyOwnerClubCoachOtp } from '../../../utils/ownerCoachInvite'

/** Owner enters OTP sent to coach phone — completes affiliation for new coaches. */
export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'team')
  const body = await readBody<{ phone?: string; code?: string; name?: string }>(event)

  await enforceRateLimit(event, 'auth:otp-verify')

  return verifyOwnerClubCoachOtp({
    clubId: club.id,
    phoneRaw: body.phone || '',
    code: body.code || '',
    name: body.name,
  })
})