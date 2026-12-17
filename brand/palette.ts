/**
 * inbox brand book — shushzerv palette
 * 55% cream · 25% gray · 17% coach red · 3% gold
 * Kept in sync with server/utils/palette.ts and app/assets/css/tokens.css
 */
export const palette = {
  brand: {
    primary: '#C41E1E',
    primaryDark: '#4A1420',
    primaryLight: '#D63A3A',
    primarySoft: '#C41E1E1A',
    gold: '#B68A3B',
    goldDark: '#9A7530',
    goldSoft: '#B68A3B24',
    cream: '#F4EFE9',
    accent: '#B68A3B',
    accentDark: '#9A7530',
    accentSoft: '#B68A3B24',
    lavender: '#E8E6E2',
    mint: '#6B1F28',
    sky: '#B68A3B',
    white: '#FFFFFF',
    navy: '#2C2C2A',
    surface: ['#C41E1E', '#B68A3B', '#6B1F28', '#4A1420'] as const,
  },
  gray: {
    50: '#F4EFE9',
    100: '#E8E6E2',
    200: '#D4D2CE',
    300: '#C0BEBA',
    400: '#A3A39F',
    500: '#6B6B67',
    600: '#52524F',
    700: '#3D3D3A',
    800: '#2C2C2A',
    900: '#1A1A18',
  },
  semantic: {
    success: '#2E7D4F',
    danger: '#C41E1E',
    warning: '#B68A3B',
    info: '#6B1F28',
  },
  schedule: {
    platformBooking: '#C41E1E',
    clubBooking: '#4A1420',
    /** Online / gateway (IPG) side bar — cool steel, not crimson or desk burgundy */
    onlineBooking: '#3B5470',
    openSlot: '#E8E6E2',
    class: '#B68A3B',
    blocked: '#A3A39F',
    match: '#6B1F28',
    tournament: '#B68A3B',
    session: '#D63A3A',
  },
  slotDisplay: {
    FREE: '#E8E6E2',
    RESERVED: '#C41E1E',
    PUBLIC: '#B68A3B',
    TEAM: '#6B1F28',
    PENDING: '#4A1420',
    CANCELLED: '#A3A39F',
    CLOSED: '#52524F',
    BLOCKED: '#1A1A18',
  },
  calendarGrid: {
    FREE: '#ece9e4',
    /** HTML: neutral fill + crimson side bar (not pink wash) */
    RESERVED_PAID: '#eceae6',
    RESERVED_UNPAID: '#fcd9a8',
    RESERVED_IPG: '#d4dce8',
    /** Side bar for online/gateway cells (matches schedule.onlineBooking) */
    RESERVED_IPG_BAR: '#3B5470',
    /** Season / package series — distinct from paid / unpaid / online */
    RESERVED_RECURRING: '#ddd4e8',
    /** Top stripe on a seasonal cell. Not the normal reserve red. */
    RESERVED_RECURRING_BAR: '#6B4C9A',
    /** Same neutral as paid — crimson bar, not pink wash */
    RESERVED_COACH: '#f3e9d3',
    PENDING: '#f4e4c4',
    /** HTML blocked cells are near-black */
    BLOCKED: '#1a1a18',
  },
} as const

export const BRAND_PRIMARY = palette.brand.primary
export const BRAND_ACCENT = palette.brand.accent
export const BRAND_CREAM = palette.brand.cream
