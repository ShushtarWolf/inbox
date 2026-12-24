import { isOfficialPilotClub, PILOT_CLUB_LAT, PILOT_CLUB_LNG } from './pilotClub.ts'
import { normalizeClubListingKey } from './listOnlyClub.ts'

export type ClubMapPoint = {
  lat: number
  lng: number
}

export type ClubMapLookup = {
  lat?: number | null
  lng?: number | null
  nameFa?: string | null
  city?: string | null
  slug?: string | null
}

/**
 * Public map pins for clubs whose DB lat/lng are still empty.
 * Keys are normalizeClubListingKey(nameFa, city). Owner-saved coordinates always win.
 */
const KNOWN_CLUB_MAP_PINS: Record<string, ClubMapPoint> = {
  [normalizeClubListingKey('مجموعه تختی (هییت تنیس شهرستان سمنان)', 'سمنان')]: { lat: 35.5731, lng: 53.3881 },
  [normalizeClubListingKey('دانشگاه علم و صنعت', 'تهران')]: { lat: PILOT_CLUB_LAT, lng: PILOT_CLUB_LNG },
  [normalizeClubListingKey('پدل هتل میراژ', 'کیش')]: { lat: 26.5484, lng: 54.0160 },
  [normalizeClubListingKey('پایگاه قهرمانی تنیس البرز', 'کرج')]: { lat: 35.8234, lng: 50.9539 },
  [normalizeClubListingKey('آکادمی تنیس پرواز', 'اصفهان')]: { lat: 32.6114, lng: 51.6702 },
  [normalizeClubListingKey('مجموعه فرهنگی ورزشی آسایش ساری', 'ساری')]: { lat: 36.5537, lng: 53.0603 },
  [normalizeClubListingKey('باشگاه تنیس هوابرد (بلوار بعثت)', 'شیراز')]: { lat: 29.6213, lng: 52.5144 },
  [normalizeClubListingKey('باشگاه تنیس پیام', 'تهران')]: { lat: 35.7416, lng: 51.4532 },
  [normalizeClubListingKey('مجموعه ورزشی نووا', 'شهریار')]: { lat: 35.6870, lng: 51.0550 },
  [normalizeClubListingKey('آکادمی تنیس بابک (آدری پدل)', 'تهران')]: { lat: 35.7560, lng: 51.4920 },
  [normalizeClubListingKey('هتل استقلال', 'تهران')]: { lat: 35.7909, lng: 51.4139 },
  [normalizeClubListingKey('مای تنیس شعبه 22 بهمن', 'اصفهان')]: { lat: 32.6228, lng: 51.6521 },
  [normalizeClubListingKey('تنیس پارک آزادی', 'تهران')]: { lat: 35.7259, lng: 51.2724 },
  [normalizeClubListingKey('مجموعه ورزشی تنیس پارک شیراز', 'شیراز')]: { lat: 29.6852, lng: 52.4525 },
  [normalizeClubListingKey('باشگاه تنیس پارت', 'سمنان')]: { lat: 35.5868, lng: 53.4147 },
  [normalizeClubListingKey('پدل هتل آراز', 'نوشهر')]: { lat: 36.5990, lng: 51.6539 },
  [normalizeClubListingKey('باشگاه تنیس اپت (تنیس استقلال)', 'تهران')]: { lat: 35.7545, lng: 51.3760 },
  [normalizeClubListingKey('باشگاه تنیس انقلاب', 'تهران')]: { lat: 35.7826, lng: 51.3993 },
  [normalizeClubListingKey('مجموعه تنیس هتل اسپیناس پالاس', 'تهران')]: { lat: 35.7931, lng: 51.3564 },
  [normalizeClubListingKey('زون کردان', 'چهارباغ')]: { lat: 35.8688, lng: 50.8263 },
  [normalizeClubListingKey('امپدل هتل میزبان', 'بابلسر')]: { lat: 36.6893, lng: 52.6347 },
  [normalizeClubListingKey('مجموعه ورزشی یونیک شیراز (قدوسی شرقی)', 'شیراز')]: { lat: 29.6252, lng: 52.4866 },
  [normalizeClubListingKey('مجموعه ورزشی تی۱۰ آجودانیه', 'تهران')]: { lat: 35.8086, lng: 51.4837 },
  [normalizeClubListingKey('آموزشگاه تنیس شهرک امید', 'تهران')]: { lat: 35.7622, lng: 51.5321 },
  [normalizeClubListingKey('پدل هتل صفاییه (آرکو کلاب)', 'یزد')]: { lat: 31.8394, lng: 54.3779 },
  [normalizeClubListingKey('تنیس هتل هما', 'تهران')]: { lat: 35.7619, lng: 51.4053 },
  [normalizeClubListingKey('پدل شهید کشوری', 'تهران')]: { lat: 35.7521, lng: 51.4405 },
}

export function isFiniteMapCoord(lat: unknown, lng: unknown): lat is number {
  return typeof lat === 'number'
    && typeof lng === 'number'
    && Number.isFinite(lat)
    && Number.isFinite(lng)
    && lat >= -90
    && lat <= 90
    && lng >= -180
    && lng <= 180
}

export function knownClubMapPin(club: ClubMapLookup): ClubMapPoint | null {
  if (isOfficialPilotClub(club)) {
    return { lat: PILOT_CLUB_LAT, lng: PILOT_CLUB_LNG }
  }
  const name = club.nameFa?.trim()
  const city = club.city?.trim()
  if (!name || !city) return null
  return KNOWN_CLUB_MAP_PINS[normalizeClubListingKey(name, city)] ?? null
}

/** Prefer stored club coordinates; otherwise use the public pin catalog. */
export function resolvePublicClubCoordinates(club: ClubMapLookup): ClubMapPoint | null {
  if (isFiniteMapCoord(club.lat, club.lng)) {
    return { lat: club.lat, lng: club.lng as number }
  }
  return knownClubMapPin(club)
}

export type HomeMapClub = ClubMapLookup & {
  id: string
  slug: string
  listOnly?: boolean
  sports?: string[]
  nameEn?: string | null
}

export function clubsForHomeMap<T extends HomeMapClub>(
  clubs: readonly T[] | null | undefined,
  filters: { city?: string; sport?: string } = {},
): Array<T & ClubMapPoint> {
  const city = filters.city?.trim() || ''
  const sport = filters.sport?.trim() || ''
  const pinned: Array<T & ClubMapPoint> = []
  for (const club of clubs ?? []) {
    if (city && club.city !== city) continue
    if (sport && !club.sports?.includes(sport)) continue
    const point = resolvePublicClubCoordinates(club)
    if (!point) continue
    pinned.push({ ...club, lat: point.lat, lng: point.lng })
  }
  return pinned
}

export type HomeMapViewId = 'iran-d' | 'iran-m' | 'tehran-d' | 'tehran-m'

type HomeMapView = {
  width: number
  height: number
  ax: number
  bx: number
  ay: number
  by: number
}

/** Affine Web-Mercator fits for the approved mockup map snapshots. */
export const HOME_MAP_VIEWS: Record<HomeMapViewId, HomeMapView> = {
  'iran-d': {
    width: 1132,
    height: 620,
    ax: 16385.715424908918,
    bx: -10007.343100466123,
    ay: 16384.447911437048,
    by: -6335.555547981302,
  },
  'iran-m': {
    width: 358,
    height: 400,
    ax: 8192.637162642277,
    bx: -5107.5275824741,
    ay: 8193.036345910865,
    by: -3110.971337784749,
  },
  'tehran-d': {
    width: 300,
    height: 230,
    ax: 262102.4448217184,
    bx: -168323.62221226978,
    ay: 262018.6860364663,
    by: -102987.08967224813,
  },
  'tehran-m': {
    width: 190,
    height: 150,
    ax: 262102.4448220553,
    bx: -168378.6222124863,
    ay: 262018.6860364663,
    by: -103027.08967224813,
  },
}

function mercatorX(lng: number) {
  return (lng + 180) / 360
}

function mercatorY(lat: number) {
  const sin = Math.sin((lat * Math.PI) / 180)
  return 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)
}

export function projectHomeMapPin(
  lat: number,
  lng: number,
  viewId: HomeMapViewId,
): { xPct: number; yPct: number; visible: boolean } {
  const view = HOME_MAP_VIEWS[viewId]
  const x = view.ax * mercatorX(lng) + view.bx
  const y = view.ay * mercatorY(lat) + view.by
  const pad = 8
  return {
    xPct: (x / view.width) * 100,
    yPct: (y / view.height) * 100,
    visible: x >= -pad && y >= -pad && x <= view.width + pad && y <= view.height + pad,
  }
}
