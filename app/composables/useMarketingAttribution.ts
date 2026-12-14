import { MARKETING_REF_STORAGE_KEY } from '#shared/clubMarketingLink.ts'

export function readStoredMarketingLinkId() {
  if (!import.meta.client) return null
  try {
    return localStorage.getItem(MARKETING_REF_STORAGE_KEY)
  }
  catch {
    return null
  }
}