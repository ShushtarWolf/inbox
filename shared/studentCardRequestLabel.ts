/**
 * FA product copy for a student-card verification *request* (not the physical card upload field).
 */
export function studentCardRequestTitleFa(clubName?: string | null): string {
  const club = String(clubName || '').trim()
  return club ? `درخواست کارت دانشجویی ${club}` : 'درخواست کارت دانشجویی'
}