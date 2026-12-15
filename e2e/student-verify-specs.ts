/**
 * Specs that CI runs on **both** phone and desktop projects (IB-98).
 */
export const STUDENT_VERIFY_DUAL_VIEWPORT_SPECS = [
  'student-verify-iust-card-label.spec.ts',
  'student-card-tier-picker.spec.ts',
] as const

export function studentVerifySpecRegex() {
  return new RegExp(
    STUDENT_VERIFY_DUAL_VIEWPORT_SPECS.map((f) => f.replace('.', '\\.')).join('|'),
  )
}

export const STUDENT_VERIFY_PHONE_PROJECT = 'student-verify-phone'
export const STUDENT_VERIFY_DESKTOP_PROJECT = 'student-verify-desktop'