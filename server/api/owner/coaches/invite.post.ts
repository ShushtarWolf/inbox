import { inviteOwnerClubCoach } from '../../../utils/ownerCoachInvite'

/**
 * Add coach by phone: OTP to coach (owner verifies) or collaboration request if profile exists.
 */
export default defineEventHandler(async (event) => {
  const { club, user } = await requireOwnerClub(event, 'team')
  const body = await readBody<{
    phone?: string
    name?: string
    clubSessionPrice?: number | string
  }>(event)

  await enforceRateLimit(event, 'auth:otp-request')

  return inviteOwnerClubCoach({
    event,
    club,
    invitedByUserId: user.id,
    phoneRaw: body.phone || '',
    name: body.name,
    clubSessionPrice: body.clubSessionPrice,
  })
})