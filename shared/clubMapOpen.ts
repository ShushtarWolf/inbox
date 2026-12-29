import { PILOT_CLUB_LAT, PILOT_CLUB_LNG, PILOT_CLUB_SLUG } from '#shared/pilotClub.ts'

export type ClubMapCoordsInput = {
  slug?: string | null
  lat?: number | null
  lng?: number | null
  coordinates?: { lat: number; lng: number } | null
}

/** Prefer API coordinates; fall back to flat lat/lng; pilot slug uses known campus pin. */
export function resolveClubMapCoordinates(club: ClubMapCoordsInput | null | undefined): { lat: number; lng: number } | null {
  if (!club) return null
  const fromObj = club.coordinates
  if (fromObj && Number.isFinite(fromObj.lat) && Number.isFinite(fromObj.lng)) {
    return { lat: fromObj.lat, lng: fromObj.lng }
  }
  if (club.lat != null && club.lng != null && Number.isFinite(club.lat) && Number.isFinite(club.lng)) {
    return { lat: club.lat, lng: club.lng }
  }
  if (club.slug === PILOT_CLUB_SLUG) {
    return { lat: PILOT_CLUB_LAT, lng: PILOT_CLUB_LNG }
  }
  return null
}

/** Same geocode string as the Google Maps embed when coordinates are missing. */
export function buildClubMapGeocodeQuery(
  club: { city?: string | null; district?: string | null },
  streetAddress: string,
): string {
  return [streetAddress, club.district, club.city].map((p) => String(p ?? '').trim()).filter(Boolean).join('، ')
}

export function buildClubOsmPinUrl(coords: { lat: number; lng: number }): string {
  const { lat, lng } = coords
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`
}

export function buildClubGoogleMapsSearchUrl(query: string): string | null {
  const trimmed = query.trim()
  if (!trimmed) return null
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`
}

/** External map link: OSM pin when we have coordinates; otherwise Google Maps (matches embed). */
export function buildClubMapExternalUrl(
  club: ClubMapCoordsInput & { city?: string | null; district?: string | null },
  streetAddress: string,
): string | null {
  const coords = resolveClubMapCoordinates(club)
  if (coords) return buildClubOsmPinUrl(coords)
  return buildClubGoogleMapsSearchUrl(buildClubMapGeocodeQuery(club, streetAddress))
}

export function buildClubMapEmbedSrc(
  club: ClubMapCoordsInput & { city?: string | null; district?: string | null },
  streetAddress: string,
): string | null {
  const coords = resolveClubMapCoordinates(club)
  if (coords) {
    const pad = 0.012
    return `https://www.openstreetmap.org/export/embed.html?bbox=${coords.lng - pad}%2C${coords.lat - pad}%2C${coords.lng + pad}%2C${coords.lat + pad}&layer=mapnik&marker=${coords.lat}%2C${coords.lng}`
  }
  const query = buildClubMapGeocodeQuery(club, streetAddress)
  if (!query) return null
  return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&output=embed`
}

/** @deprecated Use buildClubMapExternalUrl */
export const buildClubOsmExternalUrl = buildClubMapExternalUrl