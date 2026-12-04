/** aria-current for primary nav links (skip action buttons). */
export function primaryNavAriaCurrent(isActive: boolean, isAction: boolean): 'page' | undefined {
  if (isAction || !isActive) return undefined
  return 'page'
}