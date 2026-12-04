export default defineEventHandler(async (event) => {
  const { club, membership } = await requireOwnerClub(event, 'settings')

  const [courtsCount, coachesCount] = await Promise.all([
    prisma.court.count({ where: { clubId: club.id } }),
    prisma.coach.count({ where: { clubId: club.id } }),
  ])

  return {
    club: {
      id: club.id,
      slug: club.slug,
      nameFa: club.nameFa,
      nameEn: club.nameEn,
      city: club.city,
      district: club.district,
      addressFa: club.addressFa,
      addressEn: club.addressEn,
      lat: club.lat,
      lng: club.lng,
      phone: club.phone,
      receiptPhone: club.receiptPhone,
      bookingNotifyPhone: club.bookingNotifyPhone,
      whatsapp: club.whatsapp,
      instagram: club.instagram,
      telegram: club.telegram,
      website: club.website,
      eitaa: club.eitaa,
      rubika: club.rubika,
      bale: club.bale,
      image: club.image,
      openHour: club.openHour,
      closeHour: club.closeHour,
      defaultSessionDurationMinutes: club.defaultSessionDurationMinutes,
      sessionDurationsJson: club.sessionDurationsJson,
      amenitiesJson: club.amenitiesJson,
      descriptionFa: club.descriptionFa,
      descriptionEn: club.descriptionEn,
      cancellationWindowHours: club.cancellationWindowHours,
      insideWindowRefundBps: club.insideWindowRefundBps,
      rescheduleWindowHours: club.rescheduleWindowHours,
      bookingHorizonDays: club.bookingHorizonDays,
      waitlistEnabled: club.waitlistEnabled,
      allowCashAtClub: club.allowCashAtClub,
      sheba: club.sheba,
      media: await prisma.clubMedia.findMany({
        where: { clubId: club.id },
        orderBy: { sortOrder: 'asc' },
      }),
    },
    membership: {
      role: membership.role,
      isPrimary: membership.isPrimary,
    },
    counts: {
      courts: courtsCount,
      coaches: coachesCount,
    },
  }
})
