import type { Page } from '@playwright/test'

export type IosKeyboardViewportMock = {
  /** Visual viewport height when the software keyboard is up (px). */
  vvHeight?: number
  vvOffsetTop?: number
}

/**
 * Approximate iOS Safari software keyboard: shrink visualViewport + CSS vars AppModal reads.
 * Call before the first navigation on the page (e.g. in a describe beforeEach).
 */
export async function installIosKeyboardViewportMock(
  page: Page,
  { vvHeight = 380, vvOffsetTop = 0 }: IosKeyboardViewportMock = {},
) {
  await page.addInitScript(({ vvHeight, vvOffsetTop }) => {
    const state = { height: vvHeight, offsetTop: vvOffsetTop }
    const sheetKeyboardActive = () => {
      const active = document.activeElement
      if (!(active instanceof HTMLElement)) return false
      const tag = active.tagName
      if (!/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return false
      if ((active as HTMLInputElement).type === 'hidden') return false
      return Boolean(active.closest('.canva-sheet-dialog'))
    }

    const publish = () => {
      if (!sheetKeyboardActive()) return
      const inner = Math.max(1, window.innerHeight)
      const height = Math.max(1, Math.min(state.height, inner))
      const offsetTop = Math.max(0, state.offsetTop)
      const inset = Math.max(0, Math.round(inner - height - offsetTop))
      document.documentElement.style.setProperty('--app-vv-height', `${height}px`)
      document.documentElement.style.setProperty('--app-vv-offset-top', `${offsetTop}px`)
      document.documentElement.style.setProperty('--app-keyboard-inset', `${inset}px`)
      const keyboardLikely = inset > 120 || height < Math.round(inner * 0.82)
      if (keyboardLikely) {
        document.documentElement.setAttribute('data-app-keyboard', 'open')
      }
    }

    const vv = window.visualViewport
    if (vv) {
      try {
        Object.defineProperty(vv, 'height', {
          get: () => state.height,
          configurable: true,
        })
        Object.defineProperty(vv, 'offsetTop', {
          get: () => state.offsetTop,
          configurable: true,
        })
      } catch {
        // Some engines keep visualViewport read-only; focusin publish still helps.
      }
      vv.addEventListener('resize', publish)
      vv.addEventListener('scroll', publish)
    }

    window.addEventListener('focusin', () => {
      publish()
      requestAnimationFrame(publish)
    }, true)
    window.addEventListener('resize', publish)
  }, { vvHeight, vvOffsetTop })
}

export async function pinIosKeyboardCssVars(
  page: Page,
  vvHeight = 380,
  keyboardInset = 320,
) {
  await page.evaluate(
    ({ vvHeight, keyboardInset }) => {
      document.documentElement.setAttribute('data-app-keyboard', 'open')
      document.documentElement.style.setProperty('--app-keyboard-inset', `${keyboardInset}px`)
      document.documentElement.style.setProperty('--app-vv-height', `${vvHeight}px`)
    },
    { vvHeight, keyboardInset },
  )
}