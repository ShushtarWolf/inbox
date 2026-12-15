import {
  isOfficialPilotClub,
  PILOT_CLUB_NAME_FA,
  type StudentCardClubRef,
} from '#shared/studentCardCopy.ts'

/** Upload-field labels for student card proof (IB-98); request titles use studentCardRequestTitleFa. */
export function useStudentCardCopy(club: MaybeRefOrGetter<StudentCardClubRef | null | undefined>) {
  const { t } = useI18n()
  const clubRef = toRef(club)

  const cardDocumentTitle = computed(() => {
    const c = clubRef.value
    if (c && isOfficialPilotClub(c)) {
      return t('studentVerify.cardDocumentUniversity', { university: PILOT_CLUB_NAME_FA })
    }
    return t('studentVerify.cardDocument')
  })

  const cardImageLabel = computed(() =>
    t('studentVerify.cardImage', { card: cardDocumentTitle.value }),
  )

  return { cardDocumentTitle, cardImageLabel }
}