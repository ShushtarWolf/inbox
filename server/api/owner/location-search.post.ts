type NominatimPlace = {
  lat?: unknown
  lon?: unknown
  display_name?: unknown
}
type ClubLocationSearchResult = {
  lat: number
  lng: number
  label: string
}
type CachedPlaceResults = {
  expiresAt: number
  results: ClubLocationSearchResult[]
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const MAX_CACHE_ENTRIES = 500
const MIN_REQUEST_INTERVAL_MS = 1_000
const placeSearchCache = new Map<string, CachedPlaceResults>()
let nominatimQueue: Promise<void> = Promise.resolve()
let nextNominatimRequestAt = 0

function normalizePlaceResults(payload: unknown): ClubLocationSearchResult[] {
  if (!Array.isArray(payload)) return []

  return payload.slice(0, 5).flatMap((value) => {
    if (!value || typeof value !== 'object') return []
    const place = value as NominatimPlace
    const lat = Number(place.lat)
    const lng = Number(place.lon)
    const label = typeof place.display_name === 'string' ? place.display_name.trim() : ''
    if (!label || !Number.isFinite(lat) || !Number.isFinite(lng)
      || lat < -90 || lat > 90 || lng < -180 || lng > 180) return []
    return [{ lat, lng, label }]
  })
}

async function requestNominatim(url: URL): Promise<Response> {
  const request = nominatimQueue.then(async () => {
    const delay = Math.max(0, nextNominatimRequestAt - Date.now())
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay))
    nextNominatimRequestAt = Date.now() + MIN_REQUEST_INTERVAL_MS
    return fetch(url, {
      headers: {
        'user-agent': 'Inboxs club location picker (https://inboxs.ir)',
        'accept-language': 'fa,en',
        accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    })
  })
  nominatimQueue = request.then(() => undefined, () => undefined)
  return request
}

export default defineEventHandler(async (event) => {
  await requireOwnerClub(event, 'settings')
  await enforceRateLimit(event, 'owner:location-search')

  const body = await readBody<{ query?: unknown }>(event)
  const query = typeof body?.query === 'string' ? body.query.trim().replace(/\s+/g, ' ') : ''
  if (query.length < 3 || query.length > 160) {
    throw createError({ statusCode: 400, statusMessage: 'LOCATION_SEARCH_QUERY_INVALID' })
  }

  const cacheKey = query.toLocaleLowerCase()
  const cached = placeSearchCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    placeSearchCache.delete(cacheKey)
    placeSearchCache.set(cacheKey, cached)
    return { results: cached.results }
  }
  if (cached) placeSearchCache.delete(cacheKey)

  const url = new URL('https://nominatim.openstreetmap.org/search')
  url.searchParams.set('q', query)
  url.searchParams.set('format', 'jsonv2')
  url.searchParams.set('limit', '5')
  url.searchParams.set('addressdetails', '1')

  let response: Response
  try {
    response = await requestNominatim(url)
  } catch {
    throw createError({ statusCode: 503, statusMessage: 'LOCATION_SEARCH_UNAVAILABLE' })
  }
  if (!response.ok) {
    throw createError({ statusCode: 503, statusMessage: 'LOCATION_SEARCH_UNAVAILABLE' })
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw createError({ statusCode: 503, statusMessage: 'LOCATION_SEARCH_UNAVAILABLE' })
  }
  const results = normalizePlaceResults(payload)

  placeSearchCache.set(cacheKey, { results, expiresAt: Date.now() + CACHE_TTL_MS })
  while (placeSearchCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = placeSearchCache.keys().next().value
    if (!oldestKey) break
    placeSearchCache.delete(oldestKey)
  }
  setResponseHeader(event, 'cache-control', 'private, max-age=300')
  return { results }
})
